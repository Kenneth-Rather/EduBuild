"""HTTP routes for game generation."""

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile

from database import record_game
from games.extract import MAX_FILES, ExtractError, extract_text
from games.services import (
    MAX_QUESTIONS,
    MIN_QUESTIONS,
    NUM_QUESTIONS,
    generate_trivia_questions,
)


router = APIRouter()


def error_response(message: str, status_code: int):
    return JSONResponse(
        status_code=status_code,
        content={"status": "error", "message": message},
    )


async def read_request_data(request: Request):
    """Read lesson text and settings from JSON, a form, or up to 3 uploaded files."""
    content_type = request.headers.get("content-type", "")
    if content_type.startswith("application/json"):
        try:
            payload = await request.json()
        except (ValueError, UnicodeDecodeError):
            return None, None, "Request body must contain valid JSON."
        if not isinstance(payload, dict):
            return None, None, "JSON body must be an object."
        return payload, None, None

    async with request.form() as form:
        # multi_items() keeps every file, even when several share a field name.
        uploads = [
            value for _, value in form.multi_items() if isinstance(value, UploadFile)
        ]
        payload = {
            key: value
            for key, value in form.multi_items()
            if not isinstance(value, UploadFile)
        }
        if not uploads:
            return payload, None, None
        if len(uploads) > MAX_FILES:
            return None, None, f"Please upload at most {MAX_FILES} files."

        texts = []
        for upload in uploads:
            data = await upload.read()
            try:
                # OCR and file parsing are slow, so keep them off the event loop.
                text = await run_in_threadpool(extract_text, upload.filename, data)
            except ExtractError as error:
                return None, None, str(error)
            # Label each file so the AI knows where one lesson file ends.
            texts.append(text if len(uploads) == 1 else f"From {upload.filename}:\n{text}")
        return payload, "\n\n".join(texts), None


def read_num_questions(payload):
    """The teacher's question count (trivia), or the default. None if invalid."""
    raw = payload.get("num_questions", NUM_QUESTIONS)
    try:
        count = int(raw)
    except (TypeError, ValueError):
        return None
    if isinstance(raw, bool) or (isinstance(raw, float) and not raw.is_integer()):
        return None
    if not MIN_QUESTIONS <= count <= MAX_QUESTIONS:
        return None
    return count


@router.post("/generate-game/")
async def generate_game(request: Request):
    payload, uploaded_text, error = await read_request_data(request)
    if error:
        return error_response(error, 400)

    payload = payload or {}
    is_json_request = request.headers.get("content-type", "").startswith(
        "application/json"
    )
    lesson_text = uploaded_text if uploaded_text is not None else payload.get("text")
    if not isinstance(lesson_text, str) or not lesson_text.strip():
        return error_response("Provide lesson text or a lesson file.", 400)

    grade = payload.get("grade", "3")
    difficulty = payload.get("difficulty", "Easy")
    num_questions = read_num_questions(payload)
    if num_questions is None:
        return error_response(
            f"Number of questions must be between {MIN_QUESTIONS} and {MAX_QUESTIONS}.",
            400,
        )
    questions, error = generate_trivia_questions(
        lesson_text, grade, difficulty, num_questions
    )
    if error:
        return error_response(error, 502)

    form_data = {} if is_json_request else payload
    username = form_data.get("username", "demo_user").strip()[:150] or "demo_user"
    game_name = form_data.get("name", "").strip()[:255] or "Generated Trivia Game"
    record_game(username, game_name)
    return {"status": "success", "questions": questions}
