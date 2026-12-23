import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import Workbook

from backend.database import connect
from backend.explanations import EXPLANATIONS, explanation_for
from backend.import_official import CatalogueLinks, import_catalogue
from backend.main import app
from backend.questions import practice_topic

HEADERS = ["Numer pytania", "Pytanie", "Odpowiedź A", "Odpowiedź B", "Odpowiedź C",
           "Poprawna odp", "Media", "Zakres struktury", "Liczba punktów", "Kategorie"]


def workbook_bytes(invalid=False):
    book = Workbook()
    sheet = book.active
    sheet.title = "katalog"
    sheet.append(HEADERS)
    sheet.append([101, "Fixture yes/no?", "", "", "", "T", "", "PODSTAWOWY", 3, "B,B1"])
    sheet.append([102, "Fixture multiple choice?", "One", "Two", "Three", "B", "", "SPECJALISTYCZNY", 2, "B"])
    sheet.append([103, "Fixture requiring an image?", "", "", "", "N", "image.jpg", "PODSTAWOWY", 1, "B"])
    sheet.append([104, "Fixture B1 only?", "", "", "", "T", "", "PODSTAWOWY", 1, "B1"])
    sheet.append([105, "Fixture A category question?", "", "", "", "T", "", "PODSTAWOWY", 1, "A"])
    review = book.create_sheet("W trakcie weryfikacji")
    review.append(["Lp", "Numer pytania"])
    review.append([1, 999])
    if invalid:
        sheet.append([106, "Invalid key?", "One", "Two", "Three", "X", "", "SPECJALISTYCZNY", 2, "B"])
    buffer = io.BytesIO()
    book.save(buffer)
    book.close()
    return buffer.getvalue()


class CatalogueTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "test.sqlite3"
        self.data = workbook_bytes()
        self.import_data(self.data)
        self.environment = patch.dict(os.environ, {"SPOKOJNEPRAWKO_DB_PATH": str(self.path)})
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.client = TestClient(app)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def import_data(self, data):
        return import_catalogue(data, db_path=self.path, source_url="https://www.gov.pl/attachment/test", filename="test.xlsx")

    def batch(self):
        response = self.client.get("/api/questions?category=B")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_official_link_discovery(self):
        parser = CatalogueLinks()
        parser.feed('<a href="/attachment/id"><span>KATALOG&#8203;_072026.xlsx</span></a>')
        self.assertEqual(parser.links, [("https://www.gov.pl/attachment/id", "KATALOG_072026.xlsx")])

    def test_practice_topics_are_conservative_and_match_known_terms(self):
        examples = [
            ("Czy przed przejazdem kolejowym należy się zatrzymać?", "railway_crossings"),
            ("Czy pieszy ma pierwszeństwo na przejściu dla pieszych?", "pedestrian_safety"),
            ("Czy na skrzyżowaniu należy ustąpić pierwszeństwa?", "intersections"),
            ("Czy należy ustąpić pierwszeństwa?", "right_of_way"),
            ("Czy kierowca po alkoholu może prowadzić?", "alcohol_and_fitness"),
            ("Czy można przekroczyć prędkość?", "speed_and_distance"),
            ("Czy wolno wyprzedzać w tym miejscu?", "overtaking"),
            ("Co oznacza ten znak drogowy?", "signs_and_signals"),
            ("Pytanie testowe bez rozpoznawalnego tematu.", None),
        ]
        for question, expected in examples:
            with self.subTest(question=question):
                self.assertEqual(practice_topic(question), expected)

    def test_import_excludes_review_and_retains_media(self):
        with connect(self.path) as connection:
            self.assertEqual(connection.execute("SELECT COUNT(*) FROM questions").fetchone()[0], 4)
            self.assertEqual(connection.execute("SELECT media FROM questions WHERE id=103").fetchone()[0], "image.jpg")
        self.assertEqual(self.batch()["catalogue"]["excluded_review"], 1)

    def test_batch_filters_exact_category_and_missing_media_and_hides_answers(self):
        batch = self.batch()
        self.assertEqual({q["id"] for q in batch["questions"]}, {101, 102})
        self.assertEqual((batch["total"], batch["available"]), (3, 2))
        for question in batch["questions"]:
            self.assertNotIn("correct_answer", question)
            self.assertNotIn("raw_json", question)
        yes_no = next(q for q in batch["questions"] if q["id"] == 101)
        self.assertEqual(yes_no["options"], [{"id": "T", "text": "Tak"}, {"id": "N", "text": "Nie"}])

    def test_practice_batch_respects_selected_category(self):
        category_b = self.client.get("/api/questions?category=B&limit=20").json()
        category_a = self.client.get("/api/questions?category=A&limit=20").json()
        self.assertEqual(category_b["available"], 2)
        self.assertEqual({question["id"] for question in category_b["questions"]}, {101, 102})
        self.assertEqual(category_a["available"], 1)
        self.assertEqual([question["id"] for question in category_a["questions"]], [105])

    def test_practice_batch_filters_selected_topic(self):
        with connect(self.path) as connection, connection:
            connection.execute(
                "UPDATE questions SET question_pl=? WHERE id=101",
                ("Czy na skrzyżowaniu należy ustąpić pierwszeństwa?",),
            )
            connection.execute(
                "UPDATE questions SET question_pl=? WHERE id=102",
                ("Co oznacza ten znak drogowy?",),
            )

        response = self.client.get("/api/questions?category=B&topic=intersections")
        self.assertEqual(response.status_code, 200)
        batch = response.json()
        self.assertEqual(batch["total"], 1)
        self.assertEqual(batch["available"], 1)
        self.assertEqual([question["id"] for question in batch["questions"]], [101])
        self.assertEqual(batch["questions"][0]["practice_topic"], "intersections")
        self.assertEqual(self.client.get("/api/questions?topic=unknown").status_code, 400)

    def test_english_is_available_in_every_category_where_translated(self):
        with connect(self.path) as connection, connection:
            connection.execute("UPDATE questions SET raw_json=? WHERE id=105",
                               (json.dumps({"Pytanie [EN]": "Must you stop? \n"}),))
        batch = self.client.get("/api/questions?category=A&language=en").json()
        self.assertEqual([(q["id"], q["text"], q["language"]) for q in batch["questions"]],
                         [(105, "Must you stop?", "en")])
        self.assertEqual(batch["questions"][0]["options"], [{"id": "T", "text": "Yes"}, {"id": "N", "text": "No"}])
        self.assertEqual(self.client.get("/api/questions?category=B&language=en").json()["questions"], [])
        self.assertEqual(self.client.get("/api/questions/101?language=en").status_code, 404)
        self.assertEqual(self.client.get("/api/questions?category=B&language=de").status_code, 400)

    def test_ukrainian_batch_uses_translations_and_answers_with_catalogue_checksum(self):
        with connect(self.path) as connection, connection:
            connection.execute(
                "UPDATE questions SET raw_json=?, question_pl=? WHERE id=101",
                (json.dumps({"Pytanie [UA]": "Чи потрібно зупинитися?"}),
                 "Czy przed przejazdem kolejowym należy się zatrzymać?"),
            )
        response = self.client.get("/api/questions?category=B&language=uk")
        self.assertEqual(response.status_code, 200)
        batch = response.json()
        self.assertEqual(len(batch["questions"]), 1)
        question = batch["questions"][0]
        self.assertEqual(question["text"], "Чи потрібно зупинитися?")
        self.assertEqual(question["language"], "uk")
        self.assertEqual(question["practice_topic"], "railway_crossings")
        self.assertEqual(question["options"], [{"id": "T", "text": "Так"}, {"id": "N", "text": "Ні"}])

        answer = self.client.post(
            "/api/answers",
            json={
                "question_id": question["id"],
                "answer": "T",
                "dataset_sha256": batch["catalogue"]["sha256"],
            },
        )
        self.assertEqual(answer.status_code, 200)
        self.assertTrue(answer.json()["correct"])

    def test_topic_overview_counts_only_playable_questions(self):
        overview = self.client.get("/api/topics?category=B").json()
        self.assertEqual(overview["available"], 2)  # The question with missing media is excluded.
        self.assertEqual(overview["categories"], {"B": 2, "A": 1, "A1": 0, "A2": 0})
        self.assertEqual(sum(topic["available"] for topic in overview["topics"]), 0)
        self.assertEqual(self.client.get("/api/topics?category=C").status_code, 400)
        self.assertEqual(self.client.get("/api/topics?category=A&language=uk").status_code, 400)

    def test_section_filter_splits_basic_and_specialist(self):
        everything = self.client.get("/api/questions?category=B").json()["available"]
        total = 0
        for section, basic in (("basic", True), ("specialist", False)):
            data = self.client.get(f"/api/questions?category=B&section={section}").json()
            self.assertTrue(all(question["basic"] is basic for question in data["questions"]))
            overview = self.client.get(f"/api/topics?category=B&section={section}").json()
            self.assertEqual(overview["available"], data["available"])
            total += data["available"]
        self.assertEqual(total, everything)
        self.assertEqual(self.client.get("/api/questions?section=other").status_code, 400)
        self.assertEqual(self.client.get("/api/topics?section=other").status_code, 400)

    def test_single_question_never_exposes_the_answer(self):
        response = self.client.get("/api/questions/101")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["question"]["id"], 101)
        self.assertEqual(response.json()["catalogue"]["sha256"], self.batch()["catalogue"]["sha256"])
        self.assertNotIn("correct_answer", response.text)
        self.assertNotIn("raw_json", response.text)
        for path in ("/api/questions/999", "/api/questions/103", "/api/questions/101?language=uk"):
            self.assertEqual(self.client.get(path).status_code, 404, path)
        self.assertEqual(self.client.get("/api/questions/101?language=ru").status_code, 400)

    def test_answer_validation(self):
        sha = self.batch()["catalogue"]["sha256"]
        for question_id, answer, status, correct in [(101, "T", 200, True), (101, "N", 200, False),
                                                    (102, "B", 200, True), (101, "A", 400, None),
                                                    (999, "T", 404, None)]:
            response = self.client.post("/api/answers", json={"question_id": question_id, "answer": answer, "dataset_sha256": sha})
            self.assertEqual(response.status_code, status)
            if status == 200:
                self.assertEqual(response.json()["correct"], correct)
                self.assertIsNone(response.json()["explanation"])

    def test_curated_explanation_is_returned_only_for_wrong_answer(self):
        options = [
            {"id": "A", "text": "Bezpieczny, ale nie większy niż 0,5 metra."},
            {"id": "B", "text": "Bezpieczny, ale nie większy niż 1 metr."},
            {"id": "C", "text": "Bezpieczny, ale nie mniejszy niż 1 metr."},
        ]
        with connect(self.path) as connection, connection:
            connection.execute(
                "INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    3629,
                    "Jaki odstęp należy zachować podczas wyprzedzania motocykla?",
                    json.dumps(options, ensure_ascii=False),
                    "C",
                    "SPECJALISTYCZNY",
                    2,
                    "",
                    "{}",
                ),
            )
            connection.execute("INSERT INTO question_categories VALUES (3629, 'B')")
            connection.execute(
                "INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    3650,
                    "Jaki odstęp zachować w długim tunelu?",
                    json.dumps([
                        {"id": "A", "text": "Co najmniej 50 metrów."},
                        {"id": "B", "text": "Co najmniej 40 metrów."},
                        {"id": "C", "text": "Co najmniej 30 metrów."},
                    ], ensure_ascii=False),
                    "A",
                    "SPECJALISTYCZNY",
                    2,
                    "",
                    "{}",
                ),
            )
            connection.execute("INSERT INTO question_categories VALUES (3650, 'B')")

        payload = {"question_id": 3629, "answer": "A"}
        wrong = self.client.post("/api/answers", json={**payload, "language": "uk"}).json()
        self.assertFalse(wrong["correct"])
        self.assertIn("не менш як 1 метр", wrong["explanation"]["text"])
        self.assertEqual(wrong["explanation"]["article"], "Art. 24 ust. 2")
        self.assertTrue(wrong["explanation"]["source_url"].startswith("https://eli.gov.pl/"))

        correct = self.client.post("/api/answers", json={**payload, "answer": "C"}).json()
        self.assertTrue(correct["correct"])
        self.assertIsNone(correct["explanation"])

        unreviewed = self.client.post("/api/answers", json={"question_id": 101, "answer": "N"}).json()
        self.assertFalse(unreviewed["correct"])
        self.assertIsNone(unreviewed["explanation"])

        new_entry = self.client.post(
            "/api/answers",
            json={"question_id": 3650, "answer": "B", "language": "uk"},
        ).json()
        self.assertFalse(new_entry["correct"])
        self.assertIn("щонайменше 50 метрів", new_entry["explanation"]["text"])
        self.assertEqual(new_entry["explanation"]["article"], "Art. 19 ust. 4 pkt 1")

    def test_reviewed_explanations_match_verified_catalogue_keys(self):
        expected_answers = {
            3625: "B",
            3626: "B",
            3627: "C",
            3628: "A",
            3629: "C",
            3630: "C",
            3650: "A",
            7446: "B",
            13052: "A",
            13561: "A",
        }
        self.assertEqual(
            {question_id: entry["correct_answer"] for question_id, entry in EXPLANATIONS.items()},
            expected_answers,
        )
        for question_id, answer in expected_answers.items():
            with self.subTest(question_id=question_id):
                for language in ("pl", "uk", "en"):
                    explanation = explanation_for(question_id, answer, language)
                    self.assertIsNotNone(explanation)
                    self.assertEqual(explanation["language"], language)
                    self.assertEqual(explanation["text"], EXPLANATIONS[question_id][explanation["language"]])
                    self.assertTrue(explanation["article"])
                    self.assertTrue(explanation["source_url"].startswith("https://eli.gov.pl/"))
                self.assertIsNone(explanation_for(question_id, "A" if answer != "A" else "B"))

    def test_stale_catalogue(self):
        response = self.client.post("/api/answers", json={"question_id": 101, "answer": "T", "dataset_sha256": "0" * 64})
        self.assertEqual(response.status_code, 409)

    def test_query_validation(self):
        self.assertEqual(self.client.get("/api/questions?category=Z").status_code, 400)
        self.assertEqual(self.client.get("/api/questions?limit=101").status_code, 422)
        self.assertEqual(len(self.client.get("/api/questions?limit=1").json()["questions"]), 1)

    def test_repeat_import_is_idempotent_and_bad_import_preserves_data(self):
        self.import_data(self.data)
        before = self.batch()["catalogue"]["sha256"]
        with self.assertRaises(ValueError):
            self.import_data(workbook_bytes(invalid=True))
        self.assertEqual(self.batch()["catalogue"]["sha256"], before)
        self.assertEqual(self.batch()["catalogue"]["total_questions"], 3)

    def test_empty_database_gives_actionable_error(self):
        with connect(self.path) as connection, connection:
            connection.execute("DELETE FROM catalogue")
        self.assertEqual(self.client.get("/api/questions").status_code, 503)
        self.assertEqual(self.client.get("/api/health").json()["status"], "database_empty")


if __name__ == "__main__":
    unittest.main()
