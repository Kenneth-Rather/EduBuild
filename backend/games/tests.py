"""Dylan,and outside source, Tests for the FastAPI game-generation endpoint."""

import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from games import playtest
from main import app


TEACHER_EMAIL = "teacher@example.com"
TEACHER_PASSWORD = "correct-horse-battery"
PLAYTEST_REPORT = {
    "playtest_id": "test-playtest-id",
    "template_id": "trivia",
    "status": "PASS",
    "checks": [],
    "failure_summary": [],
    "artifacts": {},
}


QUESTIONS = [
    {
        "question": "What does water become when it freezes?",
        "choices": ["Ice", "Steam", "Sand"],
        "answer": "Ice",
        "source": "Water freezes into ice.",
    }
]


def saved_games():
    """(game id, teacher's email, game name) for every saved game."""
    with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
        return connection.execute(
            "SELECT g.id, t.email, g.name FROM games_game g"
            " JOIN teachers t ON t.id = g.teacher_id ORDER BY g.created_at"
        ).fetchall()


class GenerateGameTests(unittest.TestCase):
    """Verify the existing frontend request and response contract."""

    @classmethod
    def setUpClass(cls):
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.artifact_directory = tempfile.TemporaryDirectory()
        cls.database_path_patcher = patch.object(
            database, "DATABASE_PATH", Path(cls.temp_directory.name) / "test.sqlite3"
        )
        cls.database_path_patcher.start()
        cls.artifact_path_patcher = patch(
            "games.playtest.ARTIFACTS_DIR", Path(cls.artifact_directory.name)
        )
        cls.artifact_path_patcher.start()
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
        cls.artifact_path_patcher.stop()
        cls.database_path_patcher.stop()
        cls.temp_directory.cleanup()
        cls.artifact_directory.cleanup()

    def setUp(self):
        self.playtest_patcher = patch(
            "games.routes.run_playtest", return_value=PLAYTEST_REPORT
        )
        self.playtest_mock = self.playtest_patcher.start()
        with closing(sqlite3.connect(database.DATABASE_PATH)) as connection:
            with connection:
                connection.execute("DELETE FROM games_game")

    def tearDown(self):
        self.playtest_patcher.stop()

    def test_generate_game_from_json(self):
        with patch("games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)):
            response = self.client.post(
                "/api/generate-game/",
                json={
                    "text": "Cats are mammals.",
                },
            )

        self.assertEqual(response.status_code, 200)
        body = response.json()
        game_id = body.pop("game_id")
        self.assertEqual(
            body,
            {
                "status": "success",
                "questions": QUESTIONS,
                "playtest_id": "test-playtest-id",
                "playtest_status": "PASS",
            },
        )
        self.assertEqual(saved_games(), [(game_id, TEACHER_EMAIL, "Generated Trivia Game")])

    def test_monster_battle_generation_uses_its_playtest_adapter(self):
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ) as generate:
            response = self.client.post(
                "/api/generate-game/",
                json={
                    "text": "Water changes state with temperature.",
                    "genre": "Monster Battle",
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            generate.call_args.kwargs["genre"],
            "Monster Battle",
        )
        self.assertEqual(
            self.playtest_mock.call_args.kwargs["template_id"],
            "monster-battle",
        )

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
        
        generate.assert_called_once_with(
            "The water cycle.", "4", "Medium", 5, genre="Trivia"
        )
        self.playtest_mock.assert_called_once()

        game_id = response.json()["game_id"]
        self.assertEqual(saved_games(), [(game_id, TEACHER_EMAIL, "Water Cycle Quiz")])

    def test_game_that_fails_its_playtest_is_not_saved(self):
        self.playtest_mock.return_value = {**PLAYTEST_REPORT, "status": "FAIL"}
        with patch("games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)):
            response = self.client.post("/api/generate-game/", json={"text": "Cats are mammals."})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["playtest_status"], "FAIL")
        self.assertIsNone(response.json()["game_id"])
        self.assertEqual(saved_games(), [])

    def test_unsupported_playtest_report_can_be_viewed(self):
        with patch("games.routes.run_playtest", wraps=playtest.run_playtest):
            response = self.client.post(
                "/api/playtests/",
                json={
                    "template_id": "tower-defense",
                    "title": "Defense lesson",
                    "questions": QUESTIONS,
                },
            )

        self.assertEqual(response.status_code, 201)
        report = response.json()
        self.assertEqual(report["status"], "FAIL")
        self.assertFalse(report["frontend_ui_tested"])
        self.assertEqual(
            self.client.get(f"/api/playtests/{report['playtest_id']}").json(),
            report,
        )
        reports = self.client.get("/api/playtests/").json()["reports"]
        self.assertIn(report, reports)
        artifact = self.client.get(
            f"/api/playtests/{report['playtest_id']}/artifacts/video"
        )
        self.assertEqual(artifact.status_code, 404)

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

    def test_unsupported_file_type_is_rejected(self):
        response = self.client.post(
            "/api/generate-game/",
            files={"file": ("lesson.doc", b"old word file", "application/msword")},
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("isn't a supported file type", response.json()["message"])

    def test_non_utf8_text_upload_is_rejected(self):
        response = self.client.post(
            "/api/generate-game/",
            files={"file": ("lesson.txt", b"\xff", "text/plain")},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["message"],
            "lesson.txt must be saved as UTF-8 text.",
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

    def test_teacher_chosen_question_count_is_used(self):
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ) as generate:
            response = self.client.post(
                "/api/generate-game/",
                data={"num_questions": "10"},
                files={"file": ("lesson.txt", b"The water cycle.", "text/plain")},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(generate.call_args.args[3], 10)

    def test_question_count_defaults_to_five(self):
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ) as generate:
            self.client.post("/api/generate-game/", json={"text": "Cats are mammals."})

        self.assertEqual(generate.call_args.args[3], 5)

    def test_invalid_question_count_is_rejected(self):
        for bad in ("0", "21", "ten", 2.5, True):
            with self.subTest(num_questions=bad), patch(
                "games.routes.generate_trivia_questions"
            ) as generate:
                response = self.client.post(
                    "/api/generate-game/",
                    json={"text": "Cats are mammals.", "num_questions": bad},
                )

                self.assertEqual(response.status_code, 400)
                self.assertEqual(
                    response.json()["message"],
                    "Number of questions must be between 1 and 20.",
                )
                generate.assert_not_called()


if __name__ == "__main__":
    unittest.main()