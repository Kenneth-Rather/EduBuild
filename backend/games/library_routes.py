"""HTTP routes for saved games.

GET /api/games        the logged-in teacher's games, newest first (no questions)
GET /api/games/<id>   one game with its questions (no login: students use this)
"""

from fastapi import APIRouter, Request

from accounts.services import current_teacher
from games import store
from games.routes import error_response


router = APIRouter()


@router.get("/games")
async def list_games(request: Request):
    teacher = current_teacher(request)
    if teacher is None:
        return error_response(
            "Please log in to see your games.", 401, "Log in, then open My Games again."
        )
    return {"status": "success", "games": store.list_games(teacher["id"])}


@router.get("/games/{game_id}")
async def get_game(game_id: str):
    game = store.get_game(game_id)
    if game is None:
        return error_response(
            "We couldn't find this game.",
            404,
            "Check the link, or ask your teacher for a new one.",
        )
    return {"status": "success", "game": game}
