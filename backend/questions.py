"""Shared category, media availability and public question projections."""
import json
import re

from fastapi import HTTPException

from backend.database import MEDIA_DIR, SUPPORTED_CATEGORIES

SUPPORTED_PRACTICE_TOPICS = (
    "railway_crossings",
    "pedestrian_safety",
    "intersections",
    "right_of_way",
    "alcohol_and_fitness",
    "speed_and_distance",
    "overtaking",
    "signs_and_signals",
)

# Catalogue column tag and the words for TAK and NIE in each official translation.
TRANSLATIONS = {"uk": ("UA", "Так", "Ні"), "en": ("EN", "Yes", "No")}
LANGUAGES = {"pl", *TRANSLATIONS}

PRACTICE_TOPIC_RULES = (
    ("railway_crossings", re.compile(r"przejazd\w*\s+kolejow\w*|przejściu kolejowym", re.I)),
    ("pedestrian_safety", re.compile(r"pieszy|pieszych|przejści(?:e|u) dla pieszych", re.I)),
    ("intersections", re.compile(r"skrzyżow\w*", re.I)),
    ("right_of_way", re.compile(r"pierwszeństw|ustąpić pierwszeństwa|droga z pierwszeństwem", re.I)),
    ("alcohol_and_fitness", re.compile(r"alkohol|nietrzeź|trzeźw|zmęczeni", re.I)),
    ("speed_and_distance", re.compile(r"prędkoś|szybkość|odległość od poprzedz|odstęp od", re.I)),
    ("overtaking", re.compile(r"wyprzedz|omijani|wymijani", re.I)),
    ("signs_and_signals", re.compile(r"\bznak\w*|sygnalizator|sygnał świetln", re.I)),
)


def check_category(category):
    if category not in SUPPORTED_CATEGORIES:
        raise HTTPException(400, "Dostępne kategorie: B, A, A1 i A2.")


def check_language(category, language):
    if language not in LANGUAGES:
        raise HTTPException(400, "Nieobsługiwany język.")
    if language == "uk" and category != "B":
        raise HTTPException(400, "Język ukraiński jest dostępny tylko dla kategorii B.")


def has_translation(row, language):
    if language == "pl":
        return True
    tag = TRANSLATIONS[language][0]
    raw = json.loads(row["raw_json"])
    required = [f"Pytanie [{tag}]"]
    if row["correct_answer"] not in {"T", "N"}:
        required += [f"Odpowiedź {key} [{tag}]" for key in "ABC"]
    return all(str(raw.get(key) or "").strip() for key in required)


def practice_topic(question):
    """Return a cautious study topic inferred from distinctive Polish question terms."""
    for topic, pattern in PRACTICE_TOPIC_RULES:
        if pattern.search(question):
            return topic
    return None


def available_questions(connection, category, language="pl"):
    check_category(category)
    check_language(category, language)
    rows = connection.execute("""
        SELECT q.*, m.filename, m.kind, m.duration
        FROM questions q JOIN question_categories c ON c.question_id = q.id
        LEFT JOIN media_assets m ON m.original_name = q.media
        WHERE c.category = ?
    """, (category,)).fetchall()
    return [dict(row) for row in rows if has_translation(row, language) and
            (not row["media"] or (row["filename"] and (MEDIA_DIR / row["filename"]).is_file()))]


def public_question(row, language="pl"):
    question_text = row["question_pl"]
    options = json.loads(row["options_json"])
    if language != "pl":
        tag, yes, no = TRANSLATIONS[language]
        raw = json.loads(row["raw_json"])
        question_text = raw[f"Pytanie [{tag}]"].strip()
        options = ([{"id": "T", "text": yes}, {"id": "N", "text": no}]
                   if row["correct_answer"] in {"T", "N"} else
                   [{"id": key, "text": raw[f"Odpowiedź {key} [{tag}]"].strip()} for key in "ABC"])
    return {"id": row["id"], "topic": row["scope"], "practice_topic": practice_topic(row["question_pl"]),
            "question_pl": row["question_pl"],
            "text": question_text, "language": language, "options": options, "points": row["points"],
            "basic": row["correct_answer"] in {"T", "N"},
            "media": ({"url": f"/api/media/{row['filename']}", "kind": row["kind"],
                       "duration": row["duration"]} if row.get("filename") else None)}
