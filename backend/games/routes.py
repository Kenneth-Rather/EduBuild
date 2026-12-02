"""HTTP routes for game generation."""

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.datastructures import UploadFile

from accounts.services import current_teacher
from database import record_game
from games.services import generate_trivia_questions


router = APIRouter()


def error_response(message: str, status_code: int):
    return JSONResponse(
        status_code=status_code,
        content={"status": "error", "message": message},
    )


async def read_request_data(request: Request):
    """Read lesson text and settings from JSON, form, or uploaded text."""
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
        uploaded_file = next(
            (value for value in form.values() if isinstance(value, UploadFile)),
            None,
        )
        payload = {
            key: value
            for key, value in form.items()
            if not isinstance(value, UploadFile)
        }
        if uploaded_file is not None:
            if not uploaded_file.filename.lower().endswith(".txt"):
                return None, None, "Uploaded files must use the .txt extension."
            try:
                text = (await uploaded_file.read()).decode("utf-8")
            except UnicodeDecodeError:
                return None, None, "Uploaded text files must use UTF-8 encoding."
            return payload, text, None

        return payload, None, None


@router.post("/generate-game/")
async def generate_game(request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return error_response("Please log in to create a game.", 401)

    payload, uploaded_text, error = await read_request_data(request)
    if error:
        return error_response(error, 400)

    payload = payload or {}
    is_json_request = request.headers.get("content-type", "").startswith(
        "application/json"
    )
    lesson_text = uploaded_text if uploaded_text is not None else payload.get("text")
    if not isinstance(lesson_text, str) or not lesson_text.strip():
        return error_response("Provide lesson text or a .txt file.", 400)

    grade = payload.get("grade", "3")
    difficulty = payload.get("difficulty", "Easy")
    questions, error = generate_trivia_questions(lesson_text, grade, difficulty)
    if error:
        return error_response(error, 502)

    form_data = {} if is_json_request else payload
    game_name = form_data.get("name", "").strip()[:255] or "Generated Trivia Game"
    record_game(teacher["email"], game_name)
    return {"status": "success", "questions": questions}
