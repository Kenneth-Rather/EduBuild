# EduBuild FastAPI backend

The backend exposes the existing game-generation API to the React frontend:

```text
React -> FastAPI -> question-generation pipeline -> SQLite
```
## new notes for running from mac terminal: 

You need Python 3.12 (3.13 doesn't work yet; one OCR package doesn't support it).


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
pip install -r requirements.txt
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

Game records continue to be stored in `db.sqlite3` in the existing
`games_gamerecord` table.

## Headless browser playtests

Every successful generation job and one-shot generation runs an automated
headless Chromium playtest after its questions have been created. This does
not require editing or starting the frontend. The backend renders a small
browser test harness for the registered game template, opens its start screen,
and plays through the saved questions using their answer keys.

The current supported template is `trivia`. The checker verifies that:

- The start screen loads without uncaught browser console or page errors.
- Every displayed question and its choices match the saved question set.
- The correct answer is available and advances the game.
- Every saved question is played and appears on the completion screen.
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

Reports and demo files are saved under `backend/artifacts/playtests/`.
`EDUBUILD_ARTIFACTS_DIR` can point to another directory. To run the checker
against another kind of game, implement its browser interactions and terminal
conditions as a game-template adapter in `games/playtest.py` and register its
template ID. Tower defense is not implemented in the current frontend or
backend; until its UI and adapter exist, a `tower-defense` request will return
a `FAIL` with instructions to add that adapter. The report marks its scope as
`backend_playability_harness` and `frontend_ui_tested` as `false`, since this
backend-only version tests the playable contract rather than the React UI.

## Test

From `backend`:

```powershell
python -m unittest discover -s . -p "test*.py"
```

Install Chromium before running the browser integration test:

```powershell
python -m playwright install chromium
```
