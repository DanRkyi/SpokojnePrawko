# SpokojnePrawko

A free, calm trainer for the Polish driving theory exam (WORD), in Polish, Ukrainian and English.

- `/practice`: untimed practice by topic, with the correct answer after every question.
- `/exam`: a two-part exam simulation (20 basic and 12 specialist questions, 25 minutes, 68 of 74 points to pass).
- `/car`: a 3D car that shows the fluids, lights and dashboard controls checked in the practical exam.

This is an educational project, not an official WORD service.

![Homepage with a real question from the official catalogue](docs/home.jpg)

| Practice | Under the bonnet | Dashboard controls |
| --- | --- | --- |
| ![A practice question with its film](docs/practice.jpg) | ![3D engine bay with the dipstick pulled out](docs/car-engine.jpg) | ![3D dashboard showing how to switch on the low beam](docs/car-cabin.jpg) |

## How it works

- **Catalogue import.** The importer finds the current workbook on the Ministry page, validates its rows, replaces the catalogue in one transaction and stores the file's SHA-256. The July 2026 catalogue gives 2,299 questions for categories B, A, A1 and A2.
- **Exam rules on the server.** The backend draws the paper, keeps the deadlines, blocks going back and counts the points, so changing the page in the browser cannot change the result.
- **SQLite.** One server, a catalogue that is mostly read, and no accounts: a single file is enough.
- **3D car.** The model is built in code with three.js, without downloaded 3D files. The 13 checks come from the examination regulation (Dz.U. 2023 poz. 2659).

Built with [Claude Code](https://claude.com/claude-code).

## Structure

- [`backend/`](backend/README.md): FastAPI and SQLite, question catalogue import, exam rules.
- [`frontend/`](frontend/README.md): Next.js, React, Tailwind CSS and three.js.

The question database and media are not in this repository. `backend/README.md` explains how to import them from the official Ministry sources.

## Run locally

```sh
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
npm --prefix frontend install
```

Start the backend, then the frontend in a second terminal:

```sh
.venv/bin/python -m uvicorn backend.main:app --reload --port 8000
npm --prefix frontend run dev
```

Open http://localhost:3000.

## Check

```sh
.venv/bin/python -m unittest discover -s backend/tests
cd frontend && npx tsc --noEmit && npm run lint
```

## Sources

- Questions, answers, pictures and films: [Ministry of Infrastructure](https://www.gov.pl/web/infrastruktura/prawo-jazdy). Stills from these films are used in `frontend/public/road` and in the screenshots.
- Engine bay photo: [Iamjosemom, Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hyundai-1.2Kappa.jpg), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), cropped.
- Film about the vehicle check: [ABC Prawo Jazdy](https://www.youtube.com/watch?v=yZHD2PYOyRc), embedded from YouTube.
