# EduBuild FastAPI backend

The backend exposes the existing game-generation API to the React frontend:

```text
React -> FastAPI -> question-generation pipeline -> SQLite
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
