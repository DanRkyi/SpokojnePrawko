import json
import os
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.database import connect, initialize
from backend.exams import BLUEPRINT, make_paper
from backend.main import app


class ExamTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "exam.sqlite3"
        for target, value in [("backend.questions.MEDIA_DIR", Path(self.temp.name)),
                              ("backend.main.MEDIA_DIR", Path(self.temp.name))]:
            patcher = patch(target, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        environment = patch.dict(os.environ, {"SPOKOJNEPRAWKO_DB_PATH": str(self.path)})
        environment.start()
        self.addCleanup(environment.stop)
        self.now = 1000.0
        clock = patch("backend.exams.time.time", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)
        initialize()
        with connect() as connection, connection:
            index = 0
            for basic, weights in BLUEPRINT:
                for points, count in weights.items():
                    for _ in range(count):
                        index += 1
                        options = ([{"id": "T", "text": "Tak"}, {"id": "N", "text": "Nie"}] if basic else
                                   [{"id": x, "text": x} for x in "ABC"])
                        connection.execute("INSERT INTO questions VALUES (?,?,?,?,?,?,?,?)",
                                           (index, f"Fixture {index}", json.dumps(options), "T" if basic else "B",
                                            "PODSTAWOWY" if basic else "SPECJALISTYCZNY", points, "", "{}"))
                        connection.execute("INSERT INTO question_categories VALUES (?, 'B')", (index,))
            connection.execute(
                "INSERT INTO questions VALUES (?,?,?,?,?,?,?,?)",
                (
                    3629,
                    "Jaki odstęp należy zachować podczas wyprzedzania motocykla?",
                    json.dumps([
                        {"id": "A", "text": "0,5 m"},
                        {"id": "B", "text": "mniej niż 1 m"},
                        {"id": "C", "text": "co najmniej 1 m"},
                    ]),
                    "C",
                    "SPECJALISTYCZNY",
                    2,
                    "",
                    "{}",
                ),
            )
            connection.execute("INSERT INTO question_categories VALUES (3629, 'B')")
            connection.execute("INSERT INTO catalogue VALUES (1,?,?,?,?,?,?)", ("https://www.gov.pl", "https://www.gov.pl", "test.xlsx", "a" * 64, "test", 0))
        self.client = TestClient(app)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def start(self):
        response = self.client.post("/api/exams", json={"category": "B"})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def action(self, exam, action, answer=None):
        return self.client.post(f"/api/exams/{exam['id']}/{action}",
                                json={"position": exam["position"], "answer": answer})

    def test_exact_blueprint_and_no_answers_before_finish(self):
        exam = self.start()
        self.assertEqual(exam["phase"], "read")
        self.assertNotIn("correct_answer", exam["question"])
        self.assertNotIn("review", exam)
        with connect() as connection:
            paper = [json.loads(row[0]) for row in connection.execute("SELECT snapshot FROM exam_questions WHERE exam_id=? ORDER BY position", (exam["id"],))]
        self.assertEqual(len({q["id"] for q in paper}), 32)
        self.assertEqual(sum(q["points"] for q in paper), 74)
        self.assertEqual(Counter(q["points"] for q in paper[:20]), {3: 10, 2: 6, 1: 4})
        self.assertEqual(Counter(q["points"] for q in paper[20:]), {3: 6, 2: 4, 1: 2})
        self.assertTrue(all(q["correct_answer"] == "T" for q in paper[:20]))

    def test_ukrainian_exam_uses_official_question_translations(self):
        with connect() as connection, connection:
            rows = connection.execute("SELECT id, correct_answer FROM questions").fetchall()
            for row in rows:
                translated = {"Pytanie [UA]": f"Запитання {row['id']}"}
                if row["correct_answer"] not in {"T", "N"}:
                    translated.update({
                        f"Odpowiedź {key} [UA]": f"Варіант {key}"
                        for key in "ABC"
                    })
                connection.execute(
                    "UPDATE questions SET raw_json=? WHERE id=?",
                    (json.dumps(translated, ensure_ascii=False), row["id"]),
                )
        response = self.client.post("/api/exams", json={"category": "B", "language": "uk"})
        self.assertEqual(response.status_code, 200, response.text)
        question = response.json()["question"]
        self.assertEqual(question["language"], "uk")
        self.assertTrue(question["text"].startswith("Запитання "))
        self.assertTrue(all(option["text"] in {"Так", "Ні"} for option in question["options"])
                        if question["basic"] else
                        all(option["text"].startswith("Варіант ") for option in question["options"]))

    def test_reading_phase_blocked_then_ready_and_cannot_go_back(self):
        exam = self.start()
        self.assertEqual(self.action(exam, "select", "T").status_code, 409)
        ready = self.action(exam, "ready").json()
        self.assertEqual(ready["phase"], "answer")
        self.assertEqual(self.action(ready, "select", "X").status_code, 400)
        next_state = self.action(ready, "next", "T").json()
        self.assertEqual(next_state["position"], 1)
        retry = self.action(ready, "next", "N").json()
        self.assertEqual(retry["position"], 1)
        with connect() as connection:
            first = connection.execute("SELECT answer FROM exam_questions WHERE exam_id=? AND position=0", (exam["id"],)).fetchone()
        self.assertEqual(first[0], "T")

    def test_saved_choice_scores_on_timeout_and_missing_choices_get_zero(self):
        exam = self.start()
        self.now += 21
        selected = self.action(exam, "select", "T").json()
        points = selected["question"]["points"]
        self.now = 1036
        state = self.client.get(f"/api/exams/{exam['id']}").json()
        self.assertEqual(state["position"], 1)
        with connect() as connection:
            self.assertEqual(connection.execute("SELECT awarded FROM exam_questions WHERE exam_id=? AND position=0", (exam["id"],)).fetchone()[0], points)
        self.now = 2600
        result = self.client.get(f"/api/exams/{exam['id']}").json()
        self.assertTrue(result["finished"])
        self.assertEqual(result["score"], points)
        self.assertFalse(result["passed"])
        self.assertEqual(len(result["review"]), 32)

    def test_full_paper_score_and_specialist_time(self):
        exam = self.start()
        while not exam["finished"]:
            basic = exam["question"]["basic"]
            if basic:
                exam = self.action(exam, "ready").json()
            else:
                self.assertEqual(exam["question_deadline"] - exam["server_now"], 50)
            answer = "T" if basic else "C" if exam["question"]["id"] == 3629 else "B"
            exam = self.action(exam, "next", answer).json()
        self.assertEqual(exam["score"], 74)
        self.assertTrue(exam["passed"])

    def test_leaving_early_shows_only_the_questions_so_far(self):
        exam = self.start()
        exam = self.action(self.action(exam, "ready").json(), "next", "T").json()
        exam = self.action(self.action(exam, "ready").json(), "next", "N").json()
        points = self.client.get(f"/api/exams/{exam['id']}").json()["question"]["points"]
        exam = self.action(self.action(exam, "ready").json(), "select", "T").json()
        self.assertNotIn("review", exam)
        result = self.action(exam, "finish").json()
        self.assertTrue(result["finished"])
        self.assertTrue(result["ended_early"])
        self.assertFalse(result["passed"])
        self.assertEqual([item["answer"] for item in result["review"]], ["T", "N", "T"])
        self.assertEqual(result["score"], result["review"][0]["points"] + points)
        # The attempt cannot be continued, and its result does not change later.
        self.assertEqual(self.action(result, "next", "T").json()["score"], result["score"])
        self.now = 9000
        self.assertEqual(self.client.get(f"/api/exams/{exam['id']}").json()["review"], result["review"])

    def test_leaving_without_answering_the_current_question(self):
        exam = self.start()
        self.assertEqual(self.action(exam, "finish").json()["review"], [])
        exam = self.start()
        self.now += 36
        result = self.action(exam, "finish").json()
        self.assertEqual([item["answer"] for item in result["review"]], [None])
        exam = self.start()
        self.now += 26 * 60
        late = self.action(exam, "finish").json()
        self.assertFalse(late["ended_early"])
        self.assertEqual(len(late["review"]), 32)

    def test_curated_explanation_is_hidden_until_exam_review(self):
        def curated_paper(pool):
            curated = next(question for question in pool if question["id"] == 3629)
            remaining = [question for question in make_paper(pool) if question["id"] != 3629]
            return [curated, *remaining[:31]]

        with patch("backend.exams.make_paper", side_effect=curated_paper):
            exam = self.start()
            self.assertEqual(exam["question"]["id"], 3629)
            self.assertNotIn("explanation", exam["question"])

            exam = self.action(exam, "next", "A").json()
            while not exam["finished"]:
                basic = exam["question"]["basic"]
                if basic:
                    exam = self.action(exam, "ready").json()
                exam = self.action(exam, "next", "T" if basic else "B").json()

        reviewed = next(item for item in exam["review"] if item["id"] == 3629)
        self.assertEqual(reviewed["answer"], "A")
        self.assertIsNotNone(reviewed["explanation"])
        self.assertEqual(reviewed["explanation"]["article"], "Art. 24 ust. 2")

    def test_threshold_68_passes_67_fails(self):
        for target in (68, 67):
            exam = self.start()
            lost = 0
            while not exam["finished"]:
                basic = exam["question"]["basic"]
                points = exam["question"]["points"]
                if basic:
                    exam = self.action(exam, "ready").json()
                answer = "T" if basic else "C" if exam["question"]["id"] == 3629 else "B"
                if lost + points <= 74 - target:
                    lost += points
                    answer = None
                exam = self.action(exam, "next", answer).json()
            self.assertEqual(exam["score"], target)
            self.assertEqual(exam["passed"], target == 68)

    def test_disabled_category_and_insufficient_pool(self):
        self.assertEqual(self.client.post("/api/exams", json={"category": "D"}).status_code, 400)
        self.assertEqual(self.client.get("/api/questions?category=C").status_code, 400)
        with connect() as connection, connection:
            connection.execute("DELETE FROM questions WHERE id=1")
        self.assertEqual(self.client.post("/api/exams", json={"category": "B"}).status_code, 503)

    def test_video_duration_and_media_range(self):
        (Path(self.temp.name) / "video.mp4").write_bytes(b"0123456789")
        with connect() as connection, connection:
            connection.execute("INSERT INTO media_assets VALUES ('video.wmv','video.mp4','video',5,'https://www.gov.pl','hash')")
            connection.execute("UPDATE questions SET media='video.wmv' WHERE correct_answer='T'")
        exam = self.start()
        ready = self.action(exam, "ready").json()
        self.assertEqual(ready["phase"], "video")
        self.assertEqual(ready["answer_at"], 1005)
        self.assertEqual(ready["question_deadline"], 1020)
        self.assertEqual(self.action(ready, "select", "T").status_code, 409)
        self.now = 1005
        self.assertEqual(self.action(ready, "select", "T").status_code, 200)
        response = self.client.get("/api/media/video.mp4", headers={"Range": "bytes=0-3"})
        self.assertEqual(response.status_code, 206)
        self.assertEqual(response.content, b"0123")
        self.assertEqual(response.headers["content-range"], "bytes 0-3/10")
        self.assertEqual(response.headers["content-type"], "video/mp4")
        tail = self.client.get("/api/media/video.mp4", headers={"Range": "bytes=-3"})
        self.assertEqual((tail.status_code, tail.content), (206, b"789"))
        beyond = self.client.get("/api/media/video.mp4", headers={"Range": "bytes=10-"})
        self.assertEqual(beyond.status_code, 416)
        whole = self.client.get("/api/media/video.mp4")
        self.assertEqual((whole.status_code, whole.content), (200, b"0123456789"))
        self.assertEqual(whole.headers["accept-ranges"], "bytes")
        self.assertEqual(self.client.get("/api/media/missing.mp4").status_code, 404)

    def test_missing_media_not_used_and_exam_snapshot_survives_catalogue_update(self):
        exam = self.start()
        with connect() as connection, connection:
            connection.execute("UPDATE questions SET media='absent.jpg'")
        self.assertEqual(self.client.get("/api/questions").json()["questions"], [])
        self.assertEqual(self.client.post("/api/exams", json={"category": "B"}).status_code, 503)
        with connect() as connection, connection:
            connection.execute("DELETE FROM questions")
        self.assertEqual(self.client.get(f"/api/exams/{exam['id']}").status_code, 200)
        self.assertEqual(self.action(exam, "ready").status_code, 200)


if __name__ == "__main__":
    unittest.main()
