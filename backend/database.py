"""SQLite persistence for generated game records."""

import sqlite3
from contextlib import closing
from pathlib import Path


DATABASE_PATH = Path(__file__).resolve().parent / "db.sqlite3"


def initialize_database():
    """Create the game-record table when it does not already exist."""
    with closing(sqlite3.connect(DATABASE_PATH)) as connection:
        with connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS games_gamerecord (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username VARCHAR(150) NOT NULL,
                    game_name VARCHAR(255) NOT NULL
                )
                """
            )


def record_game(username: str, game_name: str):
    """Persist a generated game's owner and name."""
    with closing(sqlite3.connect(DATABASE_PATH)) as connection:
        with connection:
            connection.execute(
                "INSERT INTO games_gamerecord (username, game_name) VALUES (?, ?)",
                (username, game_name),
            )
