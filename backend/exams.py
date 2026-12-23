"""Persistent practice examinations with server-controlled sequence, timing and grading."""
import json
import random
import time
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.database import connect
from backend.explanations import explanation_for
from backend.questions import available_questions, check_category, check_language, public_question

router = APIRouter(prefix="/api/exams")
RULES_URL = "https://www.word.poznan.pl/egzaminy/teoretyczny/"
BLUEPRINT = ((True, {3: 10, 2: 6, 1: 4}), (False, {3: 6, 2: 4, 1: 2}))


class StartExam(BaseModel):
    category: str = "B"
    language: str = "pl"


class ExamAction(BaseModel):
    position: int = Field(ge=0, le=31)
    answer: str | None = None


def make_paper(pool):
    paper = []
    for basic, weights in BLUEPRINT:
        block = []
        for points, count in weights.items():
            candidates = [q for q in pool if (q["correct_answer"] in {"T", "N"}) == basic and q["points"] == points]
            if len(candidates) < count:
                raise HTTPException(503, "Za mało gotowych pytań do pełnego egzaminu w wybranym języku.")
            block.extend(random.SystemRandom().sample(candidates, count))
        random.SystemRandom().shuffle(block)
        paper.extend(block)
    return paper


def timing(exam, question):
    basic = question["correct_answer"] in {"T", "N"}
    if not basic:
        return exam["question_started_at"], exam["question_started_at"], exam["question_started_at"] + 50
    duration = (question.get("duration") or 0) if question.get("kind") == "video" else 0
    answer_start = exam["answer_started_at"]
    if answer_start is None:
        answer_start = exam["question_started_at"] + 20 + duration
    return answer_start - duration, answer_start, answer_start + 15


def advance(connection, exam, row, at):
    question = json.loads(row["snapshot"])
    awarded = question["points"] if row["answer"] == question["correct_answer"] else 0
    connection.execute("UPDATE exam_questions SET awarded=? WHERE exam_id=? AND position=?",
                       (awarded, exam["id"], exam["position"]))
    position = exam["position"] + 1
    connection.execute("UPDATE exams SET position=?, question_started_at=?, answer_started_at=NULL, finished=? WHERE id=?",
                       (position, at, int(position == 32), exam["id"]))


def synchronize(connection, exam_id, now):
    while True:
        row = connection.execute("SELECT * FROM exams WHERE id=?", (exam_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Nie znaleziono egzaminu.")
        exam = dict(row)
        if exam["finished"]:
            return exam
        current = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? AND position=?",
                                     (exam_id, exam["position"])).fetchone()
        question = json.loads(current["snapshot"])
        _, _, deadline = timing(exam, question)
        if now >= exam["deadline"]:
            # Only the current saved choice can count; remaining questions are unanswered.
            advance(connection, exam, current, exam["deadline"])
            connection.execute("UPDATE exams SET finished=1 WHERE id=?", (exam_id,))
        elif now >= deadline:
            advance(connection, exam, current, deadline)
        else:
            return exam


def state(connection, exam, now):
    result = {"id": exam["id"], "category": exam["category"], "language": exam["language"], "position": exam["position"],
              "finished": bool(exam["finished"]), "server_now": now, "deadline": exam["deadline"],
              "total_questions": 32, "maximum_points": 74, "pass_points": 68, "rules_url": RULES_URL}
    if exam["finished"]:
        rows = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? ORDER BY position", (exam["id"],)).fetchall()
        # When the time runs out, the last question ends exactly at the deadline; leaving ends it earlier.
        ended_early = exam["position"] < 32 and exam["question_started_at"] < exam["deadline"]
        if ended_early:
            rows = rows[:exam["position"]]
        score = sum(row["awarded"] for row in rows)
        review = []
        for row in rows:
            question = json.loads(row["snapshot"])
            correct_answer = question["correct_answer"]
            is_incorrect = row["answer"] is not None and row["answer"] != correct_answer
            review.append({
                **public_question(question, exam["language"]),
                "answer": row["answer"],
                "correct_answer": correct_answer,
                "awarded": row["awarded"],
                "explanation": (
                    explanation_for(question["id"], correct_answer, exam["language"])
                    if is_incorrect else None
                ),
            })
        result.update(score=score, passed=score >= 68, ended_early=ended_early, review=review)
    else:
        row = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? AND position=?",
                                 (exam["id"], exam["position"])).fetchone()
        question = json.loads(row["snapshot"])
        video_at, answer_at, end_at = timing(exam, question)
        phase = "read" if now < video_at else "video" if now < answer_at else "answer"
        result.update(question=public_question(question, exam["language"]), selected=row["answer"], phase=phase,
                      video_at=video_at, answer_at=answer_at, question_deadline=min(end_at, exam["deadline"]))
    return result


@router.post("")
def start_exam(request: StartExam):
    check_category(request.category)
    check_language(request.category, request.language)
    now = time.time()
    with connect() as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        paper = make_paper(available_questions(connection, request.category, request.language))
        exam_id = uuid.uuid4().hex
        connection.execute("INSERT INTO exams (id,category,started_at,deadline,question_started_at,language) VALUES (?,?,?,?,?,?)",
                           (exam_id, request.category, now, now + 25 * 60, now, request.language))
        connection.executemany("INSERT INTO exam_questions (exam_id,position,snapshot) VALUES (?,?,?)",
                               [(exam_id, index, json.dumps(q, ensure_ascii=False)) for index, q in enumerate(paper)])
        return state(connection, synchronize(connection, exam_id, now), now)


@router.get("/{exam_id}")
def get_exam(exam_id: str):
    with connect() as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        now = time.time()
        return state(connection, synchronize(connection, exam_id, now), now)


@router.post("/{exam_id}/{action}")
def act(exam_id: str, action: str, request: ExamAction):
    if action not in {"ready", "select", "next", "finish"}:
        raise HTTPException(404, "Nieznana operacja egzaminu.")
    with connect() as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        now = time.time()
        exam = synchronize(connection, exam_id, now)
        if action == "finish":
            # Whatever question is current by now, the learner is leaving. A saved choice still counts.
            if not exam["finished"]:
                row = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? AND position=?",
                                         (exam_id, exam["position"])).fetchone()
                if row["answer"] is not None:
                    advance(connection, exam, row, now)
                connection.execute("UPDATE exams SET finished=1 WHERE id=?", (exam_id,))
            return state(connection, synchronize(connection, exam_id, now), now)
        # Retries after a committed advance return the new state without changing it.
        if exam["finished"] or request.position < exam["position"]:
            return state(connection, exam, now)
        if request.position != exam["position"]:
            raise HTTPException(409, "Możesz odpowiedzieć tylko na bieżące pytanie.")
        row = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? AND position=?",
                                 (exam_id, exam["position"])).fetchone()
        question = json.loads(row["snapshot"])
        video_at, answer_at, _ = timing(exam, question)
        if action == "ready":
            if now < video_at:
                duration = (question.get("duration") or 0) if question.get("kind") == "video" else 0
                connection.execute("UPDATE exams SET answer_started_at=? WHERE id=?", (now + duration, exam_id))
        else:
            if now < answer_at:
                raise HTTPException(409, "Poczekaj na zakończenie czytania pytania i filmu.")
            choices = {option["id"] for option in json.loads(question["options_json"])}
            if request.answer is not None and request.answer not in choices:
                raise HTTPException(400, "Nieprawidłowa odpowiedź")
            connection.execute("UPDATE exam_questions SET answer=? WHERE exam_id=? AND position=?",
                               (request.answer, exam_id, exam["position"]))
            if action == "next":
                row = connection.execute("SELECT * FROM exam_questions WHERE exam_id=? AND position=?",
                                         (exam_id, exam["position"])).fetchone()
                advance(connection, exam, row, now)
        return state(connection, synchronize(connection, exam_id, now), now)
