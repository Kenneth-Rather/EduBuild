"""Saved games: each game, its versions, and each version's questions.

Tables follow the PA3 ERD (Game -> Version -> Question), so edits (FR-12)
and version history (FR-14) can add a new version instead of changing the schema.

Only games that passed their headless-browser play-test are saved (FR-10).
A game belongs to the teacher who made it; deleting the account deletes its games.
"""

import json
import uuid
from contextlib import closing
from datetime import datetime, timezone

import database


def _connect():
    # database.connect() reads DATABASE_PATH at call time, so tests can point it
    # at a temporary file. It also turns on foreign keys (for ON DELETE CASCADE).
    return database.connect()


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def initialize_game_tables():
    """Create the game, version and question tables when they don't exist.

    Call after database.initialize_database(), which creates the teachers table.
    """
    with closing(_connect()) as connection:
        with connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS games_game (
                    id TEXT PRIMARY KEY,
                    teacher_id INTEGER NOT NULL
                        REFERENCES teachers (id) ON DELETE CASCADE,
                    name VARCHAR(255) NOT NULL,
                    genre VARCHAR(50) NOT NULL,
                    template_id VARCHAR(50) NOT NULL,
                    grade VARCHAR(20),
                    difficulty VARCHAR(20),
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS games_game_teacher ON games_game (teacher_id);

                CREATE TABLE IF NOT EXISTS games_version (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    game_id TEXT NOT NULL REFERENCES games_game (id) ON DELETE CASCADE,
                    number INTEGER NOT NULL,
                    playtest_id TEXT,
                    created_at TEXT NOT NULL,
                    UNIQUE (game_id, number)
                );

                CREATE TABLE IF NOT EXISTS games_question (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    version_id INTEGER NOT NULL
                        REFERENCES games_version (id) ON DELETE CASCADE,
                    position INTEGER NOT NULL,
                    type VARCHAR(30) NOT NULL,
                    question TEXT NOT NULL,
                    -- The whole question as the game uses it (choices or
                    -- accepted_answers, answer, source...), so every question
                    -- type fits without changing the table.
                    question_json TEXT NOT NULL
                );
                """
            )


def save_game(teacher_id, settings, questions, playtest_id=None):
    """Save a new game as version 1 and return its id.

    `settings` is the dict from games.routes.read_settings (game_name, genre,
    template_id, grade, difficulty).
    """
    game_id = uuid.uuid4().hex  # random, so share links can't be guessed (FR-15)
    created_at = _now()
    with closing(_connect()) as connection:
        with connection:  # one transaction: all of it is saved, or none
            connection.execute(
                "INSERT INTO games_game"
                " (id, teacher_id, name, genre, template_id, grade, difficulty, created_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    game_id,
                    teacher_id,
                    settings["game_name"],
                    settings.get("genre", "Trivia"),
                    settings.get("template_id", "trivia"),
                    settings.get("grade"),
                    settings.get("difficulty"),
                    created_at,
                ),
            )
            version_id = connection.execute(
                "INSERT INTO games_version (game_id, number, playtest_id, created_at)"
                " VALUES (?, 1, ?, ?)",
                (game_id, playtest_id, created_at),
            ).lastrowid
            _insert_questions(connection, version_id, questions)
    return game_id


def _insert_questions(connection, version_id, questions):
    connection.executemany(
        "INSERT INTO games_question (version_id, position, type, question, question_json)"
        " VALUES (?, ?, ?, ?, ?)",
        [
            (
                version_id,
                position,
                q.get("type", "multiple_choice"),
                q["question"],
                json.dumps(q),
            )
            for position, q in enumerate(questions)
        ],
    )


def get_game(game_id):
    """The game with its latest version's questions, or None if there's no such game.

    Leaves out who made it: students open games by link (FR-16).
    """
    with closing(_connect()) as connection:
        game = connection.execute(
            "SELECT id, name, genre, template_id, grade, difficulty, created_at"
            " FROM games_game WHERE id = ?",
            (game_id,),
        ).fetchone()
        if game is None:
            return None
        version = connection.execute(
            "SELECT id, number FROM games_version WHERE game_id = ?"
            " ORDER BY number DESC LIMIT 1",
            (game_id,),
        ).fetchone()
        rows = connection.execute(
            "SELECT question_json FROM games_question WHERE version_id = ? ORDER BY position",
            (version["id"],),
        ).fetchall()
    return {
        **dict(game),
        "version": version["number"],
        "questions": [json.loads(row["question_json"]) for row in rows],
    }


def owns_game(game_id, teacher_id):
    """True if this game exists and belongs to this teacher."""
    with closing(_connect()) as connection:
        return connection.execute(
            "SELECT 1 FROM games_game WHERE id = ? AND teacher_id = ?", (game_id, teacher_id)
        ).fetchone() is not None


def save_new_version(game_id, teacher_id, questions, playtest_id=None):
    """Save edited questions as the game's next version (FR-12, FR-14).

    Earlier versions are kept. Returns the new version number, or None if
    there's no such game or it belongs to someone else.
    """
    created_at = _now()
    with closing(_connect()) as connection:
        with connection:  # one transaction: all of it is saved, or none
            owned = connection.execute(
                "SELECT 1 FROM games_game WHERE id = ? AND teacher_id = ?",
                (game_id, teacher_id),
            ).fetchone()
            if owned is None:
                return None
            number = connection.execute(
                "SELECT COALESCE(MAX(number), 0) + 1 FROM games_version WHERE game_id = ?",
                (game_id,),
            ).fetchone()[0]
            version_id = connection.execute(
                "INSERT INTO games_version (game_id, number, playtest_id, created_at)"
                " VALUES (?, ?, ?, ?)",
                (game_id, number, playtest_id, created_at),
            ).lastrowid
            _insert_questions(connection, version_id, questions)
    return number


def delete_game(game_id, teacher_id):
    """Delete one of this teacher's games, with its versions and questions.

    Its share link stops working, since the game is gone (FR-3).
    Returns False if there's no such game or it belongs to someone else.
    """
    with closing(_connect()) as connection:
        with connection:
            deleted = connection.execute(
                "DELETE FROM games_game WHERE id = ? AND teacher_id = ?",
                (game_id, teacher_id),
            ).rowcount
    return deleted == 1


def list_games(teacher_id):
    """A teacher's games, newest first, without their questions (FR-3)."""
    with closing(_connect()) as connection:
        rows = connection.execute(
            """
            SELECT g.id, g.name, g.genre, g.template_id, g.grade, g.difficulty,
                   g.created_at,
                   (SELECT COUNT(*) FROM games_question q
                    WHERE q.version_id = (SELECT v.id FROM games_version v
                                          WHERE v.game_id = g.id
                                          ORDER BY v.number DESC LIMIT 1))
                       AS question_count
            FROM games_game g
            WHERE g.teacher_id = ?
            ORDER BY g.created_at DESC, g.rowid DESC
            """,
            (teacher_id,),
        ).fetchall()
    return [dict(row) for row in rows]
