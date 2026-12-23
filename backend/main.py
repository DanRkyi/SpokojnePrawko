
import random
import sqlite3
from collections import Counter
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel
from fastapi.responses import FileResponse

from backend.database import MEDIA_DIR, SUPPORTED_CATEGORIES, connect, initialize
from backend.exams import router as exams_router
from backend.explanations import EXPLANATIONS, explanation_for
from backend.questions import (
    LANGUAGES,
    SUPPORTED_PRACTICE_TOPICS,
    available_questions,
    has_translation,
    practice_topic,
    public_question,
)


app = FastAPI(title="SpokojnePrawko API")
app.include_router(exams_router)


class AnswerSubmission(BaseModel):
    question_id: int
    answer: str
    language: str = "pl"
    dataset_sha256: str | None = None


@app.on_event("startup")
def start_database():
    initialize()


@app.get("/api/health")
def health_check():
    try:
        with connect() as connection:
            catalogue = connection.execute(
                "SELECT source_url, filename, sha256, imported_at, excluded_review "
                "FROM catalogue WHERE singleton=1"
            ).fetchone()
            if catalogue is None:
                return {"status": "database_empty", "app": "SpokojnePrawko"}
            count = connection.execute("SELECT COUNT(*) FROM questions").fetchone()[0]
    except sqlite3.Error as error:
        raise HTTPException(status_code=503, detail="Baza pytań jest niedostępna.") from error
    return {
        "status": "ok",
        "app": "SpokojnePrawko",
        "catalogue": {**dict(catalogue), "total_questions": count},
    }


def in_section(questions, section):
    """Basic questions are answered TAK/NIE and specialist ones A/B/C, exactly as in the exam."""
    if section is None:
        return questions
    if section not in {"basic", "specialist"}:
        raise HTTPException(status_code=400, detail="Nieznana część egzaminu.")
    return [q for q in questions if (q["correct_answer"] in {"T", "N"}) == (section == "basic")]


@app.get("/api/questions")
def get_questions(
    category: str = "B",
    limit: int = Query(default=20, ge=1, le=100),
    language: str = "pl",
    topic: str | None = None,
    section: str | None = None,
):
    if topic is not None and topic not in SUPPORTED_PRACTICE_TOPICS:
        raise HTTPException(status_code=400, detail="Nieznany temat ćwiczeń.")
    with connect() as connection:
        catalogue = connection.execute(
            "SELECT source_url, filename, sha256, imported_at, excluded_review "
            "FROM catalogue WHERE singleton=1"
        ).fetchone()
        if catalogue is None:
            raise HTTPException(
                status_code=503,
                detail="Katalog pytań nie został jeszcze zaimportowany.",
            )
        all_questions = in_section(available_questions(connection, category, language), section)
        if topic is None:
            total = connection.execute(
                "SELECT COUNT(*) FROM questions q "
                "JOIN question_categories c ON c.question_id=q.id "
                "WHERE c.category=?",
                (category,),
            ).fetchone()[0]
        else:
            all_questions = [
                question for question in all_questions
                if practice_topic(question["question_pl"]) == topic
            ]
            topic_question_texts = connection.execute(
                "SELECT q.question_pl FROM questions q "
                "JOIN question_categories c ON c.question_id=q.id "
                "WHERE c.category=?",
                (category,),
            ).fetchall()
            total = sum(practice_topic(row["question_pl"]) == topic for row in topic_question_texts)
        questions = [
            public_question(question, language)
            for question in random.SystemRandom().sample(all_questions, min(limit, len(all_questions)))
        ]
    return {
        "questions": questions,
        "total": total,
        "available": len(all_questions),
        "catalogue": {**dict(catalogue), "total_questions": total, "sha256": catalogue["sha256"]},
    }


@app.get("/api/topics")
def get_topics(category: str = "B", language: str = "pl", section: str | None = None):
    """Real question counts for the topic overview; topics are inferred, not official."""
    with connect() as connection:
        catalogue = connection.execute(
            "SELECT filename, sha256 FROM catalogue WHERE singleton=1"
        ).fetchone()
        if catalogue is None:
            raise HTTPException(status_code=503, detail="Katalog pytań nie został jeszcze zaimportowany.")
        questions = in_section(available_questions(connection, category, language), section)
        categories = {
            name: len(available_questions(connection, name)) for name in SUPPORTED_CATEGORIES
        }
    counts = Counter(practice_topic(question["question_pl"]) for question in questions)
    explained = sum(
        explanation_for(question["id"], question["correct_answer"], language) is not None
        for question in questions if question["id"] in EXPLANATIONS
    )
    return {
        "category": category,
        "language": language,
        "available": len(questions),
        "explained": explained,
        "topics": [{"id": topic, "available": counts[topic]} for topic in SUPPORTED_PRACTICE_TOPICS],
        "categories": categories,
        "catalogue": dict(catalogue),
    }


@app.get("/api/questions/{question_id}")
def get_question(question_id: int, language: str = "pl"):
    """One playable question by ID. The answer key is never included."""
    if language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Nieobsługiwany język.")
    with connect() as connection:
        catalogue = connection.execute("SELECT sha256 FROM catalogue WHERE singleton=1").fetchone()
        row = connection.execute(
            "SELECT q.*, m.filename, m.kind, m.duration FROM questions q "
            "LEFT JOIN media_assets m ON m.original_name = q.media WHERE q.id=?",
            (question_id,),
        ).fetchone()
    if catalogue is None or row is None:
        raise HTTPException(status_code=404, detail="Nie znaleziono pytania.")
    question = dict(row)
    media_ready = not question["media"] or (
        question["filename"] and (MEDIA_DIR / question["filename"]).is_file()
    )
    if not media_ready or not has_translation(question, language):
        raise HTTPException(status_code=404, detail="Pytanie jest niedostępne w tym języku.")
    return {"question": public_question(question, language), "catalogue": dict(catalogue)}


@app.post("/api/answers")
def check_answer(submission: AnswerSubmission):
    if submission.language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Nieobsługiwany język wyjaśnienia.")
    with connect() as connection:
        catalogue = connection.execute(
            "SELECT sha256 FROM catalogue WHERE singleton=1"
        ).fetchone()
        if catalogue is None:
            raise HTTPException(status_code=503, detail="Katalog pytań nie został jeszcze zaimportowany.")
        if (
            submission.dataset_sha256 is not None
            and submission.dataset_sha256 != catalogue["sha256"]
        ):
            raise HTTPException(
                status_code=409,
                detail="Katalog pytań został zaktualizowany. Wczytaj pytania ponownie.",
            )
        question = connection.execute(
            "SELECT q.* FROM questions q WHERE q.id=?",
            (submission.question_id,),
        ).fetchone()
    if question is None:
        raise HTTPException(status_code=404, detail="Nie znaleziono pytania.")
    question = dict(question)
    if submission.answer not in {
        option["id"] for option in public_question(question)["options"]
    }:
        raise HTTPException(status_code=400, detail="Nieprawidłowa odpowiedź.")
    correct = submission.answer == question["correct_answer"]
    return {
        "question_id": submission.question_id,
        "correct": correct,
        "correct_answer": question["correct_answer"],
        "explanation": (
            None if correct else
            explanation_for(question["id"], question["correct_answer"], submission.language)
        ),
    }


@app.get("/api/media/{filename}")
def get_media(filename: str):
    if Path(filename).name != filename:
        raise HTTPException(status_code=404, detail="Nie znaleziono pliku.")
    with connect() as connection:
        asset = connection.execute(
            "SELECT filename, kind FROM media_assets WHERE filename=?",
            (filename,),
        ).fetchone()
    if asset is None:
        raise HTTPException(status_code=404, detail="Nie znaleziono pliku.")
    path = MEDIA_DIR / asset["filename"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Nie znaleziono pliku.")
    # Streams the file from disk and answers the Range requests that video players send.
    return FileResponse(path)
