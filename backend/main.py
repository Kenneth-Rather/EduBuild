"""Edubuild, starts the FastAPI server, and intializes the database and game tables
when the server starts it allows the frontend to interact with the backend."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from accounts.routes import router as accounts_router
from database import initialize_database
from games.routes import router as games_router
from games.library_routes import router as library_router
from games.store import initialize_game_tables


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_database()
    initialize_game_tables()
    yield


app = FastAPI(title="EduBuild API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(accounts_router, prefix="/api")
app.include_router(games_router, prefix="/api")
app.include_router(library_router, prefix="/api")


@app.exception_handler(StarletteHTTPException)
async def handle_http_exception(request: Request, exception: StarletteHTTPException):
    if exception.status_code == 405:
        return JSONResponse(
            status_code=405,
            content={
                "status": "error",
                "message": "Only POST requests are supported.",
            },
            headers=exception.headers,
        )
    return await http_exception_handler(request, exception)


@app.get("/health")
async def health_check():
    return {"status": "ok"}
