"""Download the catalogue linked by the Ministry and replace the DB atomically.

Run from the project root: python -m backend.import_official
No media archives are downloaded by this command.
"""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import urlopen

from openpyxl import load_workbook

from backend.database import DEFAULT_DB, SOURCE_PAGE, SUPPORTED_CATEGORIES, connect, initialize


class CatalogueLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.href = None
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.href = dict(attrs).get("href")
            self.parts = []

    def handle_data(self, data):
        if self.href:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.href:
            label = " ".join(self.parts).replace("\u200b", "")
            if "xlsx" in label.lower() and "katalog" in label.lower():
                self.links.append((urljoin(SOURCE_PAGE, self.href), label))
            self.href = None


def official_download(url, maximum):
    if urlparse(url).scheme != "https" or urlparse(url).hostname != "www.gov.pl":
        raise ValueError("Only HTTPS downloads from www.gov.pl are accepted")
    with urlopen(url, timeout=60) as response:
        if urlparse(response.url).hostname != "www.gov.pl":
            raise ValueError("Unexpected download redirect")
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("Official file exceeds the download size limit")
    return data


def text(value):
    return "" if value is None else str(value).strip()


def parse_catalogue(data):
    workbook = load_workbook(BytesIO(data), read_only=True, data_only=True)
    try:
        sheet = workbook["katalog"]  # Never import the 'W trakcie weryfikacji' sheet.
        rows = sheet.iter_rows(values_only=True)
        headers = [text(value) for value in next(rows)]
        required = {"Numer pytania", "Pytanie", "Odpowiedź A", "Odpowiedź B", "Odpowiedź C",
                    "Poprawna odp", "Media", "Zakres struktury", "Liczba punktów", "Kategorie"}
        if not required.issubset(headers):
            raise ValueError("The official catalogue schema has changed")
        questions = []
        categories = []
        seen = set()
        for line, values in enumerate(rows, start=2):
            row = dict(zip(headers, values))
            if not text(row["Numer pytania"]):
                if any(text(row[key]) for key in required - {"Numer pytania"}):
                    raise ValueError(f"Missing question ID at row {line}")
                continue  # The official sheet has numbered but empty trailing rows.
            question_id = int(row["Numer pytania"])
            correct = text(row["Poprawna odp"]).upper()
            options = ([{"id": "T", "text": "Tak"}, {"id": "N", "text": "Nie"}]
                       if correct in {"T", "N"} else
                       [{"id": key, "text": text(row[f"Odpowiedź {key}"])} for key in "ABC"])
            question = text(row["Pytanie"])
            points = int(row["Liczba punktów"])
            category_list = sorted({part.strip() for part in text(row["Kategorie"]).split(",") if part.strip()})
            category_list = [category for category in category_list if category in SUPPORTED_CATEGORIES]
            if not category_list:
                continue
            if (question_id in seen or not question or not category_list or points not in {1, 2, 3}
                    or correct not in {option["id"] for option in options}
                    or not all(option["text"] for option in options)):
                raise ValueError(f"Invalid question at row {line}: {question_id}")
            seen.add(question_id)
            questions.append((question_id, question, json.dumps(options, ensure_ascii=False), correct,
                              text(row["Zakres struktury"]), points, text(row["Media"]),
                              json.dumps({k: v for k, v in row.items() if k}, ensure_ascii=False)))
            categories.extend((question_id, category) for category in category_list)
        if not questions:
            raise ValueError("The catalogue is empty")
        review_count = 0
        if "W trakcie weryfikacji" in workbook.sheetnames:
            review_count = sum(bool(row[1]) for row in workbook["W trakcie weryfikacji"].iter_rows(min_row=2, values_only=True))
        return questions, categories, review_count
    finally:
        workbook.close()


def import_catalogue(data, *, db_path, source_url, filename):
    questions, categories, review_count = parse_catalogue(data)
    digest = hashlib.sha256(data).hexdigest()
    initialize(db_path)
    with connect(db_path) as connection, connection:
        # A failed insert rolls back the entire update, retaining the previous catalogue.
        connection.execute("DELETE FROM question_categories")
        connection.execute("DELETE FROM questions")
        connection.executemany("INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?)", questions)
        connection.executemany("INSERT INTO question_categories VALUES (?, ?)", categories)
        connection.execute("INSERT OR REPLACE INTO catalogue VALUES (1, ?, ?, ?, ?, ?, ?)",
                           (SOURCE_PAGE, source_url, filename, digest, datetime.now(timezone.utc).isoformat(), review_count))
    return {"questions": len(questions), "without_media": sum(not row[6] for row in questions),
            "excluded_review": review_count, "sha256": digest}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    args = parser.parse_args()
    links = CatalogueLinks()
    links.feed(official_download(SOURCE_PAGE, 2_000_000).decode("utf-8"))
    if len(links.links) != 1:
        raise ValueError("Expected one official XLSX catalogue; inspect the Ministry page")
    url, label = links.links[0]
    # Preserve the published filename without assuming the next release's month.
    filename = next(part for part in label.split() if part.lower().endswith(".xlsx"))
    data = official_download(url, 20_000_000)
    result = import_catalogue(data, db_path=args.db, source_url=url, filename=filename)
    archive = args.db.parent / "sources"
    archive.mkdir(parents=True, exist_ok=True)
    (archive / f"{result['sha256']}.xlsx").write_bytes(data)
    print(json.dumps({**result, "source_url": url, "filename": filename}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
