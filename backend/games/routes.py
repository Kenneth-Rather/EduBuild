"""HTTP routes for game generation.

POST /api/generation-jobs/       start building a game; replies right away with a job id
GET  /api/generation-jobs/<id>   which stage that game is on, and the questions when done
POST /api/generate-game/         older one-shot version: replies only when the game is done
"""

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
from starlette.datastructures import UploadFile
from uuid import uuid4

from accounts.services import current_teacher
from games import jobs, store
from games.extract import MAX_FILES, ExtractError, extract_text
from games.playtest import list_reports, read_artifact, read_report, run_playtest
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


class PlaytestRequest(BaseModel):
    template_id: str = "trivia"
    title: str = "Generated game"
    questions: list[dict]
    generation_job_id: str | None = None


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
    # Monster Battle always gets enough questions for its 5 waves; the teacher
    # only picks a number for trivia.
    num_questions = (
        BATTLE_NUM_QUESTIONS
        if genre == MONSTER_BATTLE
        else read_num_questions(payload, NUM_QUESTIONS)
    )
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
        "template_id": payload.get(
            "template_id",
            "monster-battle" if genre == MONSTER_BATTLE else "trivia",
        ),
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


def save_if_passed(settings, questions, report):
    """Save the game to the teacher's library if it passed its play-test.

    Returns the new game id, or None: a game that failed its play-test is not
    saved (FR-10).
    """
    if report.get("status") != "PASS":
        return None
    existing_game_id = settings.get("existing_game_id")
    if existing_game_id:
        version = store.save_new_version(
            existing_game_id,
            settings["teacher_id"],
            questions,
            playtest_id=report.get("playtest_id"),
            settings=settings,
        )
        return existing_game_id if version is not None else None
    return store.save_game(
        settings["teacher_id"], settings, questions, playtest_id=report.get("playtest_id")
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

    existing_game_id = payload.get("existing_game_id")
    if existing_game_id:
        if not isinstance(existing_game_id, str) or not store.owns_game(
            existing_game_id, teacher["id"]
        ):
            return error_response(
                "We couldn't find this game in your library.",
                404,
                "Refresh My Games and try regenerating a game you own.",
            )
        settings["existing_game_id"] = existing_game_id
    settings["username"] = teacher["email"]
    settings["teacher_id"] = teacher["id"]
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


@router.get("/generation-jobs/{job_id}/playtest")
async def get_generation_job_playtest(job_id: str):
    job = jobs.get_job(job_id)
    if job is None:
        return error_response("Generation job not found.", 404)
    if not job.get("playtest_id"):
        return error_response("The generation job does not have a playtest report yet.", 404)
    report = read_report(job["playtest_id"])
    if report is None:
        return error_response("The playtest report could not be found.", 404)
    return report


def count_flags(flags):
    """How many questions the verifier fixed and removed (FR-8)."""
    return {
        action: sum(1 for f in flags if f["action"] == action)
        for action in ("fixed", "removed")
    }


def log_flags(job_id, flags):
    """Write each flagged question to the server log, so the team can see why (FR-8)."""
    for f in flags:
        print(
            f"Generation job {job_id}: question {f['question_number']} {f['action']}"
            f" ({f['reason']}): {f['question']}"
        )


def run_generation_job(job_id, text, uploads, settings):
    """Build the game in a background thread, updating the job's stage as it goes."""
    try:
        jobs.set_stage(job_id, "reading")
        try:
            lesson_text = lesson_text_from(text, uploads)
        except (ExtractError, RequestError) as error:
            return jobs.fail(job_id, str(error), error.suggestion)

        flags = []
        questions, error = generate_trivia_questions(
            lesson_text,
            settings["grade"],
            settings["difficulty"],
            settings["num_questions"],
            on_step=lambda step: jobs.set_pipeline_step(job_id, step),
            genre=settings["genre"],
            flags=flags,
        )
        log_flags(job_id, flags)
        if error:
            return jobs.fail(job_id, error, jobs.suggestion_for(error))

        jobs.set_stage(job_id, "building")
        jobs.set_stage(job_id, "playtesting")
        report = run_playtest(
            playtest_id=job_id,
            generation_job_id=job_id,
            template_id=settings["template_id"],
            title=settings["game_name"],
            questions=questions,
        )
        game_id = save_if_passed(settings, questions, report)
        if report.get("status") == "PASS" and settings.get("existing_game_id") and game_id is None:
            return jobs.fail(
                job_id,
                "This game is no longer available in your library.",
                "Refresh My Games and try again.",
            )
        jobs.finish(
            job_id,
            questions,
            playtest_id=report["playtest_id"],
            playtest_status=report["status"],
            game_id=game_id,
            checks=count_flags(flags),
        )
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

    settings["teacher_id"] = teacher["id"]
    playtest_id = uuid4().hex
    report = run_playtest(
        playtest_id=playtest_id,
        template_id=settings["template_id"],
        title=settings["game_name"],
        questions=questions,
    )
    return {
        "status": "success",
        "questions": questions,
        "playtest_id": report["playtest_id"],
        "playtest_status": report["status"],
        "game_id": save_if_passed(settings, questions, report),
    }


@router.post("/playtests/", status_code=201)
async def create_playtest_report(payload: PlaytestRequest):
    playtest_id = uuid4().hex
    report = await run_in_threadpool(
        run_playtest,
        playtest_id=playtest_id,
        template_id=payload.template_id,
        title=payload.title,
        questions=payload.questions,
        generation_job_id=payload.generation_job_id,
    )
    return report


@router.get("/playtests/")
async def get_playtest_reports():
    return {"reports": list_reports()}


@router.get("/playtests/{playtest_id}")
async def get_playtest_report(playtest_id: str):
    report = read_report(playtest_id)
    if report is None:
        return error_response("Playtest report not found.", 404)
    return report


@router.get("/playtests/{playtest_id}/artifacts/{artifact_type}")
async def get_playtest_artifact(playtest_id: str, artifact_type: str):
    path = read_artifact(playtest_id, artifact_type)
    if path is None:
        return error_response("Playtest artifact not found.", 404)
    media_type = "video/webm" if artifact_type == "video" else "image/png"
    return FileResponse(path, media_type=media_type, filename=path.name)
