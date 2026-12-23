# SpokojnePrawko

Free, calm trainer for the Polish driving theory exam (WORD), in Polish, Ukrainian and English.
Two modes: untimed practice (`/practice`) and a realistic exam simulation (`/exam`).
Also a 3D car (`/car`, three.js, built in code) for the vehicle check in the practical exam.

- `backend/`: FastAPI + SQLite. Details, API and import commands: `backend/README.md`.
- `frontend/`: Next.js 16, React 19, Tailwind 4. **Read `frontend/AGENTS.md` before writing frontend code**: this Next.js version differs from what you may remember.

## Run (from the repository root)

```sh
.venv/bin/python -m uvicorn backend.main:app --reload --port 8000
npm --prefix frontend run dev
```

The frontend on port 3000 proxies `/api/*` to port 8000.

## Check

```sh
.venv/bin/python -m unittest discover -s backend/tests
cd frontend && npx tsc --noEmit && npm run lint
```

A hook runs these after Edit/Write. It does not see files changed through shell commands, so run them yourself then.

## Rules

- **Exam rules stay as they are** unless the user asks: 32 questions, 25 minutes, 68 of 74 points to pass, server-controlled timing, no going back. The backend enforces them.
- **Every visible text needs Polish, Ukrainian and English**, in `frontend/app/i18n.ts`, not inline in components. English questions cover all categories; Ukrainian is offered only for category B.
- **Never invent legal explanations.** Entries in `backend/explanations.py` need the exact question ID, law article, official source and the user's review.
- Question text, answers and points come from the official Ministry catalogue. Never edit them by hand.
- Practice topics are guessed from question wording. Do not present them as an official WORD classification.
- User-facing backend errors are in Polish.
- Practice progress stays in the browser (`localStorage`). There are no accounts.
- The old project name `prawoai` remains only in `frontend/app/storage.ts`, which moves saved progress to the new keys. Do not remove it while old progress may exist.

## Data

`backend/data/` holds the database and about 3.6 GB of media. It is not in Git, so there is no backup there.
A hook blocks direct changes. Update it only with `python -m backend.import_official` and `python -m backend.import_media`.
