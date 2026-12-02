"""Tests for the FastAPI game-generation endpoint."""

import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from main import app


TEACHER_EMAIL = "teacher@example.com"
TEACHER_PASSWORD = "correct-horse-battery"


QUESTIONS = [
    {
        "question": "What does water become when it freezes?",
        "choices": ["Ice", "Steam", "Sand"],
        "answer": "Ice",
        "source": "Water freezes into ice.",
    }
]


class GenerateGameTests(unittest.TestCase):
    """Verify the existing frontend request and response contract."""

    @classmethod
    def setUpClass(cls):
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.database_path_patcher = patch.object(
            database, "DATABASE_PATH", Path(cls.temp_directory.name) / "test.sqlite3"
        )
        cls.database_path_patcher.start()
        database.initialize_database()
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()
        teacher_id = services.register_teacher("Mia", TEACHER_EMAIL, TEACHER_PASSWORD)
        services.verify_email_token(services.create_verification_token(teacher_id))
        cls.client.post(
            "/api/auth/login/",
            json={"email": TEACHER_EMAIL, "password": TEACHER_PASSWORD},
        )

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)
        cls.database_path_patcher.stop()
        cls.temp_directory.cleanup()

    def setUp(self):
        with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
            with connection:
                connection.execute("DELETE FROM games_gamerecord")

    def test_generate_game_from_json(self):
        with patch("games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)):
            response = self.client.post(
                "/api/generate-game/",
                json={
                    "text": "Cats are mammals.",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "success", "questions": QUESTIONS})
        with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
            record = connection.execute(
                "SELECT username, game_name FROM games_gamerecord"
            ).fetchone()
        self.assertEqual(record, (TEACHER_EMAIL, "Generated Trivia Game"))

    def test_generate_game_requires_login(self):
        with TestClient(app) as anonymous_client:
            response = anonymous_client.post(
                "/api/generate-game/", json={"text": "Cats are mammals."}
            )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["message"], "Please log in to create a game.")

    def test_generate_game_from_frontend_multipart_upload(self):
        with patch("games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)) as generate:
            response = self.client.post(
                "/api/generate-game/",
                data={
                    "grade": "4",
                    "difficulty": "Medium",
                    "name": "Water Cycle Quiz",
                },
                files={"file": ("lesson.txt", b"The water cycle.", "text/plain")},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "success")
        generate.assert_called_once_with("The water cycle.", "4", "Medium")
        with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
            record = connection.execute(
                "SELECT username, game_name FROM games_gamerecord"
            ).fetchone()
        self.assertEqual(record, (TEACHER_EMAIL, "Water Cycle Quiz"))

    def test_generate_game_from_urlencoded_form(self):
        with patch("games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)):
            response = self.client.post(
                "/api/generate-game/",
                data={"text": "Cats are mammals.", "name": "Science"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "success")

    def test_empty_text_is_rejected(self):
        response = self.client.post("/api/generate-game/", json={"text": " "})

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["status"], "error")

    def test_malformed_json_is_rejected(self):
        response = self.client.post(
            "/api/generate-game/",
            content="{",
            headers={"content-type": "application/json"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["message"], "Request body must contain valid JSON.")

    def test_non_text_upload_is_rejected(self):
        response = self.client.post(
            "/api/generate-game/",
            files={"file": ("lesson.pdf", b"not a text file", "application/pdf")},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["message"], "Uploaded files must use the .txt extension.")

    def test_non_utf8_text_upload_is_rejected(self):
        response = self.client.post(
            "/api/generate-game/",
            files={"file": ("lesson.txt", b"\xff", "text/plain")},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["message"],
            "Uploaded text files must use UTF-8 encoding.",
        )

    def test_non_post_method_returns_existing_error_shape(self):
        response = self.client.get("/api/generate-game/")

        self.assertEqual(response.status_code, 405)
        self.assertEqual(
            response.json(),
            {"status": "error", "message": "Only POST requests are supported."},
        )

    def test_health_check(self):
        response = self.client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_ai_failure_returns_error(self):
        with patch(
            "games.routes.generate_trivia_questions",
            return_value=([], "The writer AI's answer was not in the right format."),
        ):
            response = self.client.post(
                "/api/generate-game/",
                json={"text": "Cats are mammals."},
            )

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["status"], "error")


if __name__ == "__main__":
    unittest.main()