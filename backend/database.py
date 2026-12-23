"""Persistent official question catalogue; no network access on application startup."""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parent / "data" / "spokojneprawko.sqlite3"
SOURCE_PAGE = "https://www.gov.pl/web/infrastruktura/prawo-jazdy"
SUPPORTED_CATEGORIES = ("B", "A", "A1", "A2")
MEDIA_DIR = Path(__file__).resolve().parent / "data" / "media"

SCHEMA = """
CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    question_pl TEXT NOT NULL,
    options_json TEXT NOT NULL,
    correct_answer TEXT NOT NULL,
    scope TEXT NOT NULL,
    points INTEGER NOT NULL CHECK (points BETWEEN 1 AND 3),
    media TEXT NOT NULL,
    raw_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS question_categories (
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    category TEXT NOT NULL,
    PRIMARY KEY (question_id, category)
);
CREATE INDEX IF NOT EXISTS category_index ON question_categories(category);
CREATE TABLE IF NOT EXISTS catalogue (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    source_page TEXT NOT NULL,
    source_url TEXT NOT NULL,
    filename TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    excluded_review INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media_assets (
    original_name TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    duration REAL NOT NULL DEFAULT 0,
    source_url TEXT NOT NULL,
    source_sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    started_at REAL NOT NULL,
    deadline REAL NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    question_started_at REAL NOT NULL,
    answer_started_at REAL,
    finished INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS exam_questions (
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    answer TEXT,
    awarded INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (exam_id, position)
);
"""


@contextmanager
def connect(path=None):
    db_path = Path(path or os.environ.get("SPOKOJNEPRAWKO_DB_PATH", DEFAULT_DB))
    db_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(db_path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
    finally:
        connection.close()


def initialize(path=None):
    with connect(path) as connection:
        connection.executescript(SCHEMA)
        columns = {row[1] for row in connection.execute("PRAGMA table_info(exams)")}
        if "language" not in columns:
            connection.execute("ALTER TABLE exams ADD COLUMN language TEXT NOT NULL DEFAULT 'pl'")
            connection.commit()
