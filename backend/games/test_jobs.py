"""Dylan, Tests for generation with progress: /api/generation-jobs/."""

import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from games import jobs, store
from games.tests import QUESTIONS, TEACHER_EMAIL, TEACHER_PASSWORD
from main import app
from pipeline.stages import CHECKING, READING, WRITING_QUESTIONS


class GenerationJobTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # A throwaway database with one logged-in, verified teacher.
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.database_path_patcher = patch.object(
            database, "DATABASE_PATH", Path(cls.temp_directory.name) / "test.sqlite3"
        )
        cls.database_path_patcher.start()
        database.initialize_database()
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()
        cls.teacher_id = services.register_teacher("Mia", TEACHER_EMAIL, TEACHER_PASSWORD)
        services.verify_email_token(services.create_verification_token(cls.teacher_id))
        cls.client.post(
            "/api/auth/login/",
            json={"email": TEACHER_EMAIL, "password": TEACHER_PASSWORD},
        )

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)
        cls.database_path_patcher.stop()
        cls.temp_directory.cleanup()

    def start(self, **kwargs):
        response = self.client.post("/api/generation-jobs/", **kwargs)
        return response, response.json()

    def wait_until_finished(self, job_id):
        for _ in range(200):
            job = self.client.get(f"/api/generation-jobs/{job_id}").json()
            if job["status"] != "running":
                return job
            time.sleep(0.02)
        self.fail("job never finished")

    def test_job_reports_each_stage_then_the_questions(self):
        seen = []
        job_id_known = threading.Event()
        release = threading.Event()

        def slow_generate(text, grade, difficulty, num_questions, on_step, genre, flags):
            job_id_known.wait(2)
            for step in (READING, WRITING_QUESTIONS, CHECKING):
                on_step(step)
                seen.append(self.client.get(f"/api/generation-jobs/{job_id}").json()["stage"])
            release.wait(2)
            # The verifier fixed one question and removed two (FR-8).
            flags.extend(
                {"question_number": n, "question": "Q", "reason": "Not in the lesson.", "action": action}
                for n, action in ((1, "fixed"), (2, "removed"), (3, "removed"))
            )
            return QUESTIONS, None

        with patch("games.store.save_game", return_value="game123") as save, patch(
            "games.routes.generate_trivia_questions", side_effect=slow_generate
        ), patch(
            "games.routes.run_playtest",
            return_value={"playtest_id": "test-playtest-id", "status": "PASS"},
        ) as playtest:
            response, body = self.start(
                data={"name": "Bees", "num_questions": "3"},
                files={"files": ("bees.txt", b"Bees make honey.", "text/plain")},
            )
            job_id = body["job_id"]
            job_id_known.set()
            self.assertEqual(response.status_code, 202)
            self.assertEqual(
                [stage["id"] for stage in body["stages"]],
                ["reading", "writing", "checking", "building", "playtesting"],
            )
            release.set()
            job = self.wait_until_finished(job_id)

        self.assertEqual(seen, ["reading", "writing", "checking"])
        self.assertEqual(job["status"], "done")
        self.assertEqual(job["questions"], QUESTIONS)
        self.assertEqual(job["checks"], {"fixed": 1, "removed": 2})

        self.assertEqual(job["playtest_status"], "PASS")
        self.assertEqual(job["playtest_id"], "test-playtest-id")
        self.assertEqual(job["game_id"], "game123")
        teacher_id, settings, saved_questions = save.call_args.args
        self.assertEqual(settings["username"], TEACHER_EMAIL)
        self.assertEqual(settings["game_name"], "Bees")
        self.assertEqual(saved_questions, QUESTIONS)
        self.assertEqual(save.call_args.kwargs["playtest_id"], "test-playtest-id")
        playtest.assert_called_once()

    def test_ai_error_keeps_the_stage_and_gives_a_suggestion(self):
        def failing_generate(text, grade, difficulty, num_questions, on_step, genre, flags):
            on_step(READING)
            on_step(WRITING_QUESTIONS)
            return [], "The writer AI's answer was not in the right format."

        with patch("games.routes.generate_trivia_questions", side_effect=failing_generate):
            _, body = self.start(json={"text": "Cats are mammals."})
            job = self.wait_until_finished(body["job_id"])

        self.assertEqual(job["status"], "error")
        self.assertEqual(job["stage"], "writing")
        self.assertEqual(job["suggestion"], jobs.TRY_AGAIN)

    def test_unreadable_file_fails_at_reading_with_a_suggestion(self):
        with patch("games.routes.generate_trivia_questions") as generate:
            _, body = self.start(files={"files": ("lesson.pdf", b"not a pdf", "application/pdf")})
            job = self.wait_until_finished(body["job_id"])

        self.assertEqual(job["status"], "error")
        self.assertEqual(job["stage"], "reading")
        self.assertIn("couldn't open lesson.pdf", job["message"])
        self.assertIn("opens on your computer", job["suggestion"])
        generate.assert_not_called()

    def test_crash_does_not_leave_the_job_running(self):
        with patch("games.routes.generate_trivia_questions", side_effect=RuntimeError("boom")):
            _, body = self.start(json={"text": "Cats are mammals."})
            job = self.wait_until_finished(body["job_id"])

        self.assertEqual(job["status"], "error")
        self.assertEqual(job["message"], jobs.GENERIC_ERROR)

    def test_bad_requests_are_refused_before_a_job_starts(self):
        cases = [
            ({"json": {"text": " "}}, "Provide lesson text or a lesson file."),
            ({"json": {"text": "Cats.", "num_questions": 50}}, "Number of questions must be between 1 and 20."),
            (
                {"files": [("files", (f"n{i}.txt", b"x", "text/plain")) for i in range(4)]},
                "Please upload at most 3 files.",
            ),
        ]
        for kwargs, message in cases:
            with self.subTest(message=message):
                response, body = self.start(**kwargs)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(body["message"], message)
                self.assertTrue(body["suggestion"])

    def test_job_requires_login(self):
        with TestClient(app) as anonymous_client, patch(
            "games.routes.generate_trivia_questions"
        ) as generate:
            response = anonymous_client.post(
                "/api/generation-jobs/", json={"text": "Cats are mammals."}
            )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["message"], "Please log in to create a game.")
        self.assertTrue(response.json()["suggestion"])
        generate.assert_not_called()

    def test_monster_battle_asks_for_thirty_questions(self):
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ) as generate, patch("games.store.save_game"), patch(
            "games.routes.run_playtest",
            return_value={"playtest_id": "test-playtest-id", "status": "PASS"},
        ):
            _, body = self.start(json={"text": "Bees make honey.", "genre": "Monster Battle"})
            self.wait_until_finished(body["job_id"])

        self.assertEqual(generate.call_args.args[3], 30)
        self.assertEqual(generate.call_args.kwargs["genre"], "Monster Battle")

    def test_regeneration_saves_a_tested_version_to_the_existing_game(self):
        game_id = store.save_game(
            self.teacher_id,
            {
                "game_name": "Bees",
                "genre": "Trivia",
                "template_id": "trivia",
                "grade": "3",
                "difficulty": "Easy",
            },
            QUESTIONS,
            playtest_id="initial-pass",
        )
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ), patch(
            "games.routes.run_playtest",
            return_value={"playtest_id": "regeneration-pass", "status": "PASS"},
        ):
            _, body = self.start(
                data={
                    "existing_game_id": game_id,
                    "name": "Bees - Grade 5",
                    "genre": "Trivia",
                    "grade": "5",
                    "difficulty": "Hard",
                    "num_questions": "5",
                },
                files={"files": ("bees.txt", b"Bees make honey.", "text/plain")},
            )
            job = self.wait_until_finished(body["job_id"])

        self.assertEqual(job["status"], "done")
        self.assertEqual(job["game_id"], game_id)
        latest = store.get_game(game_id)
        self.assertEqual(latest["version"], 2)
        self.assertEqual(latest["name"], "Bees - Grade 5")
        self.assertEqual(latest["grade"], "5")
        self.assertEqual(latest["difficulty"], "Hard")
        self.assertEqual(store.get_version(game_id, 1)["grade"], "3")

    def test_regeneration_requires_a_game_owned_by_the_teacher(self):
        response, body = self.start(
            json={"existing_game_id": "not-your-game", "text": "Bees make honey."}
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(body["status"], "error")

    def test_failed_regeneration_leaves_the_current_version_unchanged(self):
        game_id = store.save_game(
            self.teacher_id,
            {
                "game_name": "Bees",
                "genre": "Trivia",
                "template_id": "trivia",
                "grade": "3",
                "difficulty": "Easy",
            },
            QUESTIONS,
            playtest_id="initial-pass",
        )
        with patch(
            "games.routes.generate_trivia_questions", return_value=(QUESTIONS, None)
        ), patch(
            "games.routes.run_playtest",
            return_value={"playtest_id": "regeneration-fail", "status": "FAIL"},
        ):
            _, body = self.start(
                data={"existing_game_id": game_id, "name": "New title"},
                files={"files": ("bees.txt", b"Bees make honey.", "text/plain")},
            )
            job = self.wait_until_finished(body["job_id"])

        self.assertEqual(job["playtest_status"], "FAIL")
        self.assertIsNone(job["game_id"])
        self.assertEqual(store.get_game(game_id)["version"], 1)
        self.assertEqual(store.get_game(game_id)["name"], "Bees")

    def test_unknown_genre_is_refused(self):
        response, body = self.start(json={"text": "Bees.", "genre": "Racing"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(body["message"], "Racing isn't a game type we can make yet.")

    def test_unknown_job_says_what_to_do(self):
        response = self.client.get("/api/generation-jobs/does-not-exist")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["suggestion"], "Go back to Create Game and generate it again.")


class PipelineSuggestionTests(unittest.TestCase):
    def test_every_pipeline_error_has_a_suggestion(self):
        for message in (
            "The lesson is empty.",
            "None of the questions matched the lesson.",
            "The writer AI's answer was not in the right format.",
            "anything unexpected",
        ):
            self.assertTrue(jobs.suggestion_for(message))


if __name__ == "__main__":
    unittest.main()
