# SpokojnePrawko backend

FastAPI + SQLite. Run commands from the repository root in the project Python environment (Python 3.10+).

```sh
python -m pip install -r backend/requirements-media.txt
python -m backend.import_official
python -m backend.import_media --workers 6
python -m uvicorn backend.main:app --reload --port 8000
```

Start the frontend with `npm run dev` from its directory. It proxies `/api/*` to `http://127.0.0.1:8000` (override using `BACKEND_URL`).

## Supported categories and official data

Only **B, A, A1, A2** are imported and accepted by the API. Questions shared with other categories remain if relevant to these four; buses, trucks, trams, tractors, B1 and AM are not offered as categories.

Source: [Ministerstwo Infrastruktury — Prawo jazdy](https://www.gov.pl/web/infrastruktura/prawo-jazdy).

The importer discovers the current XLSX link on the Ministry page. It imports only `katalog`, excluding `W trakcie weryfikacji`. It retains original IDs, Polish text, official answer keys, point values, category mappings, media names and original rows (including published translations). The catalogue contains no Russian explanations; no AI-generated answers are used.

Run `python -m backend.import_official` to update. Rows are validated before transactional replacement. Deleted questions disappear from the active catalogue. The source URL, filename, SHA-256 and import time are stored; source workbooks are archived by checksum. Existing exam attempts keep their question snapshots and keys. Practice answer submissions with a stale catalogue checksum receive HTTP 409.

Default database: `backend/data/spokojneprawko.sqlite3`. Set `SPOKOJNEPRAWKO_DB_PATH` to use another file. Generated databases, media and source downloads are gitignored. A fresh checkout requires imports. Startup does not download data or silently insert demo questions.

The July 2026 catalogue imported on 2026-11-13 contains 2,299 unique questions for the supported categories (2,135 for B) and references 1,828 unique media files. Counts describe this specific version.

## Media

The media importer reads the ZIP directories and downloads only members referenced by the imported questions using HTTP byte ranges. It uses these official sources:

- [Main media archive](https://www.gov.pl/pliki/mi/multimedia_do_pytan.zip).
- [Supplementary archive, version 2026-10-16](https://www.gov.pl/attachment/71d22a89-4c2d-4b08-9f47-99286bb0c964).

Names are matched by Unicode-normalized, case-insensitive basenames, without fuzzy matching. ZIP CRCs are checked. Images are validated and converted to JPEG; videos are converted from WMV to H.264 MP4 with browser-compatible pixel format and fast-start metadata. Source checksums and URLs are retained. Files are atomically published before registering them in SQLite. Repeat the command to resume skipped/completed work; review `backend/data/media-import-report.json` for missing or failed files. Media source URLs are explicit constants: inspect the Ministry page when updating archive versions.

Only questions with no media or an existing registered media file are served. The API never silently substitutes a different image or asks a media-dependent question without its file. If import is still running, practice counts reflect current availability; examinations require enough available questions in every points/type group.

## Practice examination

Rules verified against [WORD Poznań](https://www.word.poznan.pl/egzaminy/teoretyczny/) and [the examination regulation, §19](https://eli.gov.pl/api/acts/DU/2023/2659/text.html) on 2026-11-13:

- 32 questions; maximum 25 minutes; pass at 68 of 74 points.
- 20 basic TAK/NIE: ten worth 3 points, six worth 2, four worth 1.
- 12 specialist A/B/C: six worth 3 points, four worth 2, two worth 1.
- Basic: up to 20 seconds for reading (can finish reading early), one video playback where present, then 15 seconds to answer. A still image appears in the answer phase; a video holds its final frame.
- Specialist: 50 seconds for reading and answering.
- No return to earlier questions. Selected choices are saved immediately and graded when advancing or on timeout; unanswered questions score zero. Results and keys appear after completion only.

This is a **learning simulation**, not a state examination or a reproduction of a specific WORD computer interface. Server timestamps govern progression. Attempts and question snapshots persist in SQLite, with an unguessable session ID in browser session storage. Refresh and select the exam tab to resume; time continues in background and offline. Video resumes at the elapsed offset after reload and cannot be rewound in the exam UI. Practice/review videos have playback controls. A media error blocks answers and asks the learner to restart.

## API

- `GET /api/health`: application/catalogue readiness.
- `GET /api/questions?category=B&limit=20&language=pl`: random practice batch, counts, media URLs and catalogue checksum; no answer keys. Add an optional `topic` filter (`railway_crossings`, `pedestrian_safety`, `intersections`, `right_of_way`, `alcohol_and_fitness`, `speed_and_distance`, `overtaking` or `signs_and_signals`) to practice one study area; omitting it preserves the unfiltered random batch. Add `section=basic` (TAK/NIE) or `section=specialist` (A/B/C) to practice one exam part. Questions include a cautious `practice_topic` hint when their Polish wording matches a known study area, otherwise `null`. English (`language=en`) is available for every category and Ukrainian (`language=uk`) for category B, both from the official translations; topic hints are still derived from the original Polish wording.
- `GET /api/questions/{question_id}?language=pl`: one playable question by its official ID, without the answer key. Returns 404 when it is missing, has no media file yet or has no translation.
- `GET /api/topics?category=B&language=pl`: number of available questions per practice topic and per category, and how many have a reviewed explanation. Accepts the same `section` filter.
- `POST /api/answers`: `{ "question_id": 123, "answer": "T", "language": "pl", "dataset_sha256": "<catalogue checksum>" }`. A reviewed `explanation` is included only for a wrong answer when an explanation exists for that exact catalogue question; otherwise it is `null`.
- `GET /api/media/{filename}`: registered media only, with range requests for video.
- `POST /api/exams`: `{ "category": "B", "language": "pl" }`; creates a complete 32-question attempt. English (`en`) is available for every category, Ukrainian (`uk`) for category B.
- `GET /api/exams/{id}`: synchronize deadlines and retrieve current state (or final review).
- `POST /api/exams/{id}/ready`: `{ "position": 0 }`; finish reading early.
- `POST /api/exams/{id}/finish`: `{ "position": 0 }`; end the attempt early. The saved choice of the current question counts, and the review (`ended_early: true`) holds only the questions so far. The attempt cannot be continued.
- `POST /api/exams/{id}/select`: `{ "position": 0, "answer": "T" }`; save current choice.
- `POST /api/exams/{id}/next`: same body; commit and advance. `answer: null` skips.

The API is intended for local learning, not for conducting secure supervised exams. There is no account system or external publication.

## Reviewed answer explanations

Explanations are manually authored for exact catalogue question IDs in `backend/explanations.py`; the explanations are not generated by AI and are not inferred from heuristic practice-topic labels. Each entry records its expected answer, Polish, Ukrainian and English wording, legal article, official source URL and review date. The backend suppresses an entry if the official answer key for that ID changes. Practice shows an explanation after a wrong answer; exam review includes it only after the exam is finished. The English wording was translated from the Polish text with AI and reviewed by the project author on 2026-12-23. An entry without an English text falls back to the Polish one, marked as Polish. The first reviewed batch covers ten text-only specialist category B questions (IDs 3625–3630, 3650, 7446, 13052 and 13561), based on the consolidated Road Traffic Act and verified in ELI on 2026-11-14. Question 13562 is not covered: its keyed answer says to adapt speed to visibility “regardless of speed limits,” which conflicts with the legal requirement to obey the applicable speed limit. Questions requiring interpretation of images or video are not included until their media can be reviewed.

## Checks

```sh
python -m pip install -r backend/requirements-dev.txt
python -m unittest discover -s backend/tests -v
```

Tests use temporary databases and synthetic questions, covering official import, category filtering, media availability/range serving, exact exam composition, server timing, no return, timeout scoring, 68/67 boundaries, and persistent snapshots.
