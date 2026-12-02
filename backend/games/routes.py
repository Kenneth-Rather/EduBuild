"""HTTP routes for game generation.

POST /api/generation-jobs/       start building a game; replies right away with a job id
GET  /api/generation-jobs/<id>   which stage that game is on, and the questions when done
POST /api/generate-game/         older one-shot version: replies only when the game is done
"""

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile

from accounts.services import current_teacher
from database import record_game
from games import jobs
from games.extract import MAX_FILES, ExtractError, extract_text
from games.services import (
    BATTLE_NUM_QUESTIONS,
    GENRES,
    MAX_QUESTIONS,
    MONSTER_BATTLE,
    MIN_QUESTIONS,
    NUM_QUESTIONS,
    generate_trivia_questions,
)


router = APIRouter()


class RequestError(Exception):
    """A problem with what was sent, with a next step for the teacher."""

    def __init__(self, message, suggestion):
        super().__init__(message)
        self.suggestion = suggestion


def error_response(message: str, status_code: int, suggestion: str | None = None):
    content = {"status": "error", "message": message}
    if suggestion:
        content["suggestion"] = suggestion
    return JSONResponse(status_code=status_code, content=content)


async def read_request_data(request: Request):
    """Read settings, lesson text and up to 3 uploaded files (not yet read for text).

    Returns (payload, text, uploads), where uploads is a list of (filename, bytes).
    """
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("application/json"):
        try:
            payload = await request.json()
        except (ValueError, UnicodeDecodeError):
            raise RequestError(
                "Request body must contain valid JSON.", "Send the request again."
            )
        if not isinstance(payload, dict):
            raise RequestError("JSON body must be an object.", "Send the request again.")
        return payload, payload.get("text"), []

    async with request.form() as form:
        # multi_items() keeps every file, even when several share a field name.
        files = [v for _, v in form.multi_items() if isinstance(v, UploadFile)]
        payload = {k: v for k, v in form.multi_items() if not isinstance(v, UploadFile)}
        if len(files) > MAX_FILES:
            raise RequestError(
                f"Please upload at most {MAX_FILES} files.",
                f"Remove a file so there are {MAX_FILES} or fewer, then generate again.",
            )
        uploads = [(file.filename, await file.read()) for file in files]
        return payload, payload.get("text"), uploads


def read_settings(request: Request, payload):
    """Genre, grade, difficulty, number of questions and game name."""
    genre = payload.get("genre", "Trivia")
    if genre not in GENRES:
        raise RequestError(
            f"{genre} isn't a game type we can make yet.",
            "Pick " + " or ".join(GENRES) + " on Create Game.",
        )
    # Monster Battle needs enough questions for its 5 waves.
    default_count = BATTLE_NUM_QUESTIONS if genre == MONSTER_BATTLE else NUM_QUESTIONS
    num_questions = read_num_questions(payload, default_count)
    if num_questions is None:
        raise RequestError(
            f"Number of questions must be between {MIN_QUESTIONS} and {MAX_QUESTIONS}.",
            f"Pick a number from {MIN_QUESTIONS} to {MAX_QUESTIONS}.",
        )
    is_json = request.headers.get("content-type", "").startswith("application/json")
    form_data = {} if is_json else payload
    return {
        "genre": genre,
        "grade": payload.get("grade", "3"),
        "difficulty": payload.get("difficulty", "Easy"),
        "num_questions": num_questions,
        "username": form_data.get("username", "demo_user").strip()[:150] or "demo_user",
        "game_name": form_data.get("name", "").strip()[:255] or "Generated Trivia Game",
    }


def read_num_questions(payload, default=NUM_QUESTIONS):
    """The teacher's question count (trivia), or the default. None if invalid."""
    raw = payload.get("num_questions", default)
    try:
        count = int(raw)
    except (TypeError, ValueError):
        return None
    if isinstance(raw, bool) or (isinstance(raw, float) and not raw.is_integer()):
        return None
    if not MIN_QUESTIONS <= count <= MAX_QUESTIONS:
        return None
    return count


def lesson_text_from(text, uploads):
    """The lesson: the text of every uploaded file, or the text that was sent.

    Slow for scanned PDFs (OCR), so call it off the main event loop.
    Raises ExtractError or RequestError.
    """
    if uploads:
        texts = []
        for filename, data in uploads:
            file_text = extract_text(filename, data)
            # Label each file so the AI knows where one lesson file ends.
            texts.append(file_text if len(uploads) == 1 else f"From {filename}:\n{file_text}")
        return "\n\n".join(texts)
    if not has_text(text):
        raise no_lesson_error()
    return text


def has_text(text):
    return isinstance(text, str) and bool(text.strip())


def no_lesson_error():
    return RequestError(
        "Provide lesson text or a lesson file.",
        "Upload a PDF, Word, PowerPoint or text file with the lesson in it.",
    )


# ---- Generation with progress (used by the website) ----


@router.post("/generation-jobs/", status_code=202)
async def start_generation_job(request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return error_response(
            "Please log in to create a game.",
            401,
            "Log in (or create an account), then generate the game again.",
        )

    try:
        payload, text, uploads = await read_request_data(request)
        settings = read_settings(request, payload)
        if not uploads and not has_text(text):
            raise no_lesson_error()
    except RequestError as error:
        return error_response(str(error), 400, error.suggestion)

    settings["username"] = teacher["email"]
    job_id = jobs.create_job()
    jobs.start_in_background(run_generation_job, job_id, text, uploads, settings)
    return {"status": "accepted", "job_id": job_id, "stages": jobs.STAGES}


@router.get("/generation-jobs/{job_id}")
async def get_generation_job(job_id: str):
    job = jobs.get_job(job_id)
    if job is None:
        return error_response(
            "We lost track of this game. The server may have restarted.",
            404,
            "Go back to Create Game and generate it again.",
        )
    return job


def run_generation_job(job_id, text, uploads, settings):
    """Build the game in a background thread, updating the job's stage as it goes."""
    try:
        jobs.set_stage(job_id, "reading")
        try:
            lesson_text = lesson_text_from(text, uploads)
        except (ExtractError, RequestError) as error:
            return jobs.fail(job_id, str(error), error.suggestion)

        questions, error = generate_trivia_questions(
            lesson_text,
            settings["grade"],
            settings["difficulty"],
            settings["num_questions"],
            on_step=lambda step: jobs.set_pipeline_step(job_id, step),
            genre=settings["genre"],
        )
        if error:
            return jobs.fail(job_id, error, jobs.suggestion_for(error))

        jobs.set_stage(job_id, "building")
        record_game(settings["username"], settings["game_name"])
        jobs.finish(job_id, questions)
    except Exception as error:  # never leave the page spinning forever
        print(f"Generation job {job_id} crashed: {error!r}")
        jobs.fail(job_id, jobs.GENERIC_ERROR, jobs.TRY_AGAIN)


# ---- One-shot generation (no progress) ----


@router.post("/generate-game/")
async def generate_game(request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return error_response("Please log in to create a game.", 401)

    try:
        payload, text, uploads = await read_request_data(request)
        # OCR and file parsing are slow, so keep them off the event loop.
        lesson_text = await run_in_threadpool(lesson_text_from, text, uploads)
        settings = read_settings(request, payload)
    except (RequestError, ExtractError) as error:
        return error_response(str(error), 400, error.suggestion)

    questions, error = generate_trivia_questions(
        lesson_text,
        settings["grade"],
        settings["difficulty"],
        settings["num_questions"],
        genre=settings["genre"],
    )
    if error:
        return error_response(error, 502, jobs.suggestion_for(error))

    record_game(teacher["email"], settings["game_name"])
    return {"status": "success", "questions": questions}
