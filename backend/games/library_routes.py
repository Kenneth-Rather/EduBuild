"""HTTP routes for saved games.

GET    /api/games        the logged-in teacher's games, newest first (no questions)
GET    /api/games/<id>   one game with its questions (no login: students use this)
DELETE /api/games/<id>   delete one of the logged-in teacher's games
PUT    /api/games/<id>/questions   save edited questions as the game's next version
GET    /api/games/<id>/versions   list the logged-in teacher's versions
POST   /api/games/<id>/versions/<number>/restore   restore a version as a new version
PUT    /api/games/<id>/publication   turn the share link on or off
"""

from uuid import uuid4

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool

from accounts.services import current_teacher
from games import store
from games.playtest import run_playtest
from games.routes import error_response
from pipeline.orchestrator import is_good_question

# Same limit as the most questions a teacher can ask the AI for, with room to add.
MAX_EDITED_QUESTIONS = 50


router = APIRouter()


def not_logged_in():
    return error_response(
        "Please log in to see your games.", 401, "Log in, then open My Games again."
    )


@router.get("/games")
async def list_games(request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    return {"status": "success", "games": store.list_games(teacher["id"])}


@router.get("/games/{game_id}")
async def get_game(game_id: str, request: Request):
    game = store.get_game(game_id)
    if game is None:
        return error_response(
            "We couldn't find this game.",
            404,
            "Check the link, or ask your teacher for a new one.",
        )
    teacher = current_teacher(request)
    if not game["is_published"] and (
        teacher is None or not store.owns_game(game_id, teacher["id"])
    ):
        return error_response("This game isn't available.", 404)
    return {"status": "success", "game": game}


@router.get("/games/{game_id}/versions")
async def list_game_versions(game_id: str, request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    versions = store.list_versions(game_id, teacher["id"])
    if not versions:
        return error_response(
            "We couldn't find this game in your library.",
            404,
            "Refresh My Games to see your current list.",
        )
    return {"status": "success", "versions": versions}


@router.get("/games/{game_id}/versions/{version_number}")
async def get_game_version(game_id: str, version_number: int, request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    if not store.owns_game(game_id, teacher["id"]):
        return error_response("We couldn't find this game in your library.", 404)
    version = store.get_version(game_id, version_number)
    if version is None:
        return error_response("We couldn't find that game version.", 404)
    return {"status": "success", "game": version}


@router.post("/games/{game_id}/versions/{version_number}/restore")
async def restore_game_version(
    game_id: str, version_number: int, request: Request
):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    if not store.owns_game(game_id, teacher["id"]):
        return error_response("We couldn't find this game in your library.", 404)
    version = store.get_version(game_id, version_number)
    if version is None:
        return error_response("We couldn't find that game version.", 404)

    report = await run_in_threadpool(
        run_playtest,
        playtest_id=uuid4().hex,
        template_id=version["template_id"],
        title=version["name"],
        questions=version["questions"],
    )
    if report.get("status") != "PASS":
        return error_response(
            "That version did not pass its automatic test, so it wasn't restored.",
            422,
            "Choose another version or review its questions before restoring it.",
        )

    saved_version = store.save_new_version(
        game_id,
        teacher["id"],
        version["questions"],
        playtest_id=report.get("playtest_id"),
        settings=version,
    )
    if saved_version is None:
        return error_response("We couldn't find this game in your library.", 404)
    return {"status": "success", "game": store.get_game(game_id)}


@router.put("/games/{game_id}/publication")
async def update_game_publication(game_id: str, request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    try:
        body = await request.json()
    except ValueError:
        body = None
    published = body.get("published") if isinstance(body, dict) else None
    if not isinstance(published, bool):
        return error_response("Choose whether the game link should be on or off.", 400)

    result = store.set_published(game_id, teacher["id"], published)
    if result == "not_found":
        return error_response("We couldn't find this game in your library.", 404)
    if result == "not_tested":
        return error_response(
            "Only a game that passes its automatic test can be published.",
            422,
        )
    return {"status": "success", "is_published": published}


@router.put("/games/{game_id}/questions")
async def save_edited_questions(game_id: str, request: Request):
    """The teacher's edited questions (FR-12). Like a generated game, they're
    play-tested first and only saved if the test passes (FR-9, FR-10)."""
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    game = store.get_game(game_id)
    if game is None or not store.owns_game(game_id, teacher["id"]):
        return error_response(
            "We couldn't find this game in your library.",
            404,
            "Refresh My Games to see your current list.",
        )

    try:
        body = await request.json()
    except ValueError:
        body = None
    questions = body.get("questions") if isinstance(body, dict) else None
    if not isinstance(questions, list) or not questions:
        return error_response("A game needs at least one question.", 400, "Add a question, then save again.")
    if len(questions) > MAX_EDITED_QUESTIONS:
        return error_response(
            f"A game can have at most {MAX_EDITED_QUESTIONS} questions.",
            400,
            "Delete some questions, then save again.",
        )
    bad = [n for n, q in enumerate(questions, start=1) if not is_good_question(q)]
    if bad:
        return error_response(
            f"Question {bad[0]} is missing something it needs.",
            400,
            "Every question needs its text, a correct answer, and the lesson passage it comes from.",
        )

    report = await run_in_threadpool(
        run_playtest,
        playtest_id=uuid4().hex,
        template_id=game["template_id"],
        title=game["name"],
        questions=questions,
    )
    if report.get("status") != "PASS":
        return error_response(
            "The edited game didn't pass its automatic test, so it wasn't saved.",
            422,
            "Check the questions you changed, then save again.",
        )

    version = store.save_new_version(
        game_id, teacher["id"], questions, playtest_id=report.get("playtest_id")
    )
    if version is None:  # deleted while it was being tested
        return error_response("We couldn't find this game in your library.", 404)
    return {"status": "success", "game": store.get_game(game_id)}


@router.delete("/games/{game_id}")
async def delete_game(game_id: str, request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return not_logged_in()
    # Someone else's game gets the same answer as a missing one, so this
    # can't be used to check which game ids exist.
    if not store.delete_game(game_id, teacher["id"]):
        return error_response(
            "We couldn't find this game in your library.",
            404,
            "Refresh My Games to see your current list.",
        )
    return {"status": "success"}
