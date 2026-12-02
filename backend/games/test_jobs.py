"""Tests for generation with progress: /api/generation-jobs/."""

import threading
import time
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from games import jobs
from games.tests import QUESTIONS
from main import app
from pipeline.stages import CHECKING, READING, WRITING_QUESTIONS


class GenerationJobTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client_context = TestClient(app)
        cls.client = cls.client_context.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client_context.__exit__(None, None, None)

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

        def slow_generate(text, grade, difficulty, num_questions, on_step):
            job_id_known.wait(2)
            for step in (READING, WRITING_QUESTIONS, CHECKING):
                on_step(step)
                seen.append(self.client.get(f"/api/generation-jobs/{job_id}").json()["stage"])
            release.wait(2)
            return QUESTIONS, None

        with patch("games.routes.record_game") as record, patch(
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
        self.assertEqual(job["playtest_status"], "PASS")
        self.assertEqual(job["playtest_id"], "test-playtest-id")
        record.assert_called_once_with("demo_user", "Bees")
        playtest.assert_called_once()

    def test_ai_error_keeps_the_stage_and_gives_a_suggestion(self):
        def failing_generate(text, grade, difficulty, num_questions, on_step):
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
