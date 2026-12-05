# EduBuild FastAPI backend

The backend exposes the existing game-generation API to the React frontend:

```text
React -> FastAPI -> question-generation pipeline -> SQLite
```
## new notes for running from mac terminal: 

Use Python 3.12 for all features, including OCR for scanned PDFs. Python 3.13
and newer can install and run the backend, but scanned-PDF OCR is unavailable
because its ONNX Runtime dependency does not provide compatible wheels.


```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Start the backend (every time, from `backend`):

```bash
source .venv/bin/activate
uvicorn main:app
```

Leave out `--reload` on Mac: it keeps restarting because `.venv` is inside
`backend`.

second terminal: 

```bash
cd frontend
npm install        # first time only
npm run dev
```

Then open `http://localhost:5173`.

## new notes for running from Windows PowerShell:

First time only, from the `EduBuild` folder:

```powershell
Copy-Item .env.example backend\.env
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

If you already have a Python 3.13+ environment, the regular requirements install
works there but skips scanned-PDF OCR. To keep your existing environment and
enable OCR, from `backend` create and activate a separate Python 3.12
environment:

```powershell
py -3.12 -m venv .venv312
.\.venv312\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Every time, from `backend`, activate first, then use the "Run it" commands below:

```powershell
.\.venv\Scripts\Activate.ps1
```

Second PowerShell window:

```powershell
cd frontend
npm install        # first time only
npm run dev
```

## Run it

From `backend`:

```powershell
python -m pip install -r requirements.txt
python -m playwright install chromium
python -m uvicorn main:app --reload
```

The API is available at `http://127.0.0.1:8000`. Interactive API
documentation is available at `/docs`.

## Generate a game

The existing `POST /api/generate-game/` endpoint accepts JSON:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/api/generate-game/ `
  -ContentType "application/json" `
  -Body '{"text":"The water cycle includes evaporation."}'
```

It also accepts a multipart `.txt` upload with the same `file`, `grade`,
`difficulty`, `name`, and `username` fields used by the frontend. The response
shape remains `{ "status": "success", "questions": [...] }`; failures return
`{ "status": "error", "message": "..." }`.

Passed games are stored in `db.sqlite3` as a game, numbered versions, and
questions for each version. The older `games_gamerecord` table remains for
compatibility; the teacher library uses `games_game`, `games_version`, and
`games_question`.

## Regenerate and restore games

On a saved game's page, choose **Regenerate**, upload the lesson again, and
choose the updated settings. The backend generates and play-tests the new
questions before saving them as the next version of that same game. A failed
playtest leaves the saved version unchanged. The page's **Version history**
section lets the teacher view an earlier version or restore it; restoring runs
the playtest again and creates another version rather than deleting history.

## Publish or turn off a game link

On the game's page, choose **Share**. The share link includes the game's
random ID. The **Share link is on/off** switch controls whether people without
the teacher's login can open it. Turning the link off does not delete the game
or its history; turning it back on makes the same link available again. A
student opening a disabled link sees the unavailable-game page.

## Headless browser playtests

Every successful generation job and one-shot generation runs an automated
headless Chromium playtest after its questions have been created. Regenerated
and restored versions use the same test. This does
not require editing or starting the frontend. The backend renders a small
browser test harness for the registered game template, opens its start screen,
and plays through the saved questions using their answer keys.

The supported templates are `trivia` and `monster-battle` (selected
automatically for the corresponding game genre). The checker verifies that:

- The start screen loads without uncaught browser console or page errors.
- Trivia: every displayed question and its choices match the saved question
  set, the answer advances the game, and the completion screen matches the
  questions actually played.
- Monster Battle: generated multiple-choice and typed questions are valid,
  each simulated question matches the saved set, and the five-wave battle
  reaches victory. Unused saved questions are allowed because the simulated
  battle has a fixed number of turns.
- A demo video and start/end screenshots are saved when Chromium is available.

The result is `PASS` only if all checks pass. Otherwise it is `FAIL`, and the
report's `failure_summary` lists the failed check, details, and suggested next
step. A missing Playwright browser or an unsupported template is reported as a
failure instead of being silently treated as a pass.

### Run a playtest manually

The API can test a question set directly, without calling the AI generator:

```powershell
Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8000/api/playtests/ `
  -ContentType "application/json" `
  -Body '{"template_id":"trivia","title":"Water Cycle","questions":[{"question":"What does water become when it freezes?","choices":["Ice","Steam","Sand"],"answer":"Ice","source":"Water freezes into ice."}]}'
```

The response contains a `playtest_id`, the `PASS` or `FAIL` status, each check,
and URLs for the report, video, and screenshots. Retrieve a report with
`GET /api/playtests/{playtest_id}`; list reports with `GET /api/playtests/`.
Generation-job reports are also available at
`GET /api/generation-jobs/{job_id}/playtest`. Artifact URLs in the report are
served by the API.

The backend renders a browser-playable contract harness; `frontend_ui_tested`
remains `false`, so this does not assert that the React/Phaser interface itself
was rendered. Reports and demo files are saved under `backend/artifacts/playtests/`.
`EDUBUILD_ARTIFACTS_DIR` can point to another directory. To run the checker
against another kind of game, implement its browser interactions and terminal
conditions as a game-template adapter in `games/playtest.py` and register its
template ID. Tower defense is not implemented in the current frontend or
backend; until its UI and adapter exist, a `tower-defense` request will return
a `FAIL` with instructions to add that adapter. The report marks its scope as
`backend_playability_harness`.

## Test

From `backend`:

```powershell
python -m unittest discover -s . -p "test*.py"
```

Install Chromium before running the browser integration test:

```powershell
python -m playwright install chromium
```
