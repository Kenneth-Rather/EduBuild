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

## Test

From `backend`:

```powershell
python -m unittest discover -s . -p "*tests.py"
```
- `games/tests.py` sends sample requests and checks the responses.
