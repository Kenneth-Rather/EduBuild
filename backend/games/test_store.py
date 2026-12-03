"""Tests for saved games: games/store.py and GET /api/games."""

import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import database
from accounts import services
from games import store
from games.tests import QUESTIONS, TEACHER_PASSWORD
from main import app


TYPED_QUESTION = {
    "type": "type_answer",
    "question": "What do bees make?",
    "answer": "Honey",
    "accepted_answers": ["honey"],
    "source": "Bees make honey.",
}
MIXED_QUESTIONS = QUESTIONS + [TYPED_QUESTION]
PASS = {"playtest_id": "test-playtest-id", "status": "PASS"}
FAIL = {"playtest_id": "test-playtest-id", "status": "FAIL"}


def settings(game_name="Water Quiz", **extra):
    return {"game_name": game_name, "genre": "Trivia", "template_id": "trivia",
            "grade": "4", "difficulty": "Easy", **extra}


def make_teacher(email="mia@example.com"):
    teacher_id = services.register_teacher("Mia", email, TEACHER_PASSWORD)
    services.verify_email_token(services.create_verification_token(teacher_id))
    return teacher_id


class StoreTestCase(unittest.TestCase):
    """A fresh temporary database (with all tables) for every test."""

    def setUp(self):
        temp_directory = tempfile.TemporaryDirectory()
        self.addCleanup(temp_directory.cleanup)
        patcher = patch.object(
            database, "DATABASE_PATH", Path(temp_directory.name) / "test.sqlite3"
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        database.initialize_database()
        store.initialize_game_tables()
        self.teacher_id = make_teacher()


class StoreTests(StoreTestCase):
    def test_saved_game_comes_back_with_its_questions_in_order(self):
        game_id = store.save_game(self.teacher_id, settings(), MIXED_QUESTIONS, "pt1")

        game = store.get_game(game_id)
        self.assertEqual(game["id"], game_id)
        self.assertEqual(game["name"], "Water Quiz")
        self.assertEqual((game["genre"], game["template_id"]), ("Trivia", "trivia"))
        self.assertEqual((game["grade"], game["difficulty"]), ("4", "Easy"))
        self.assertEqual(game["version"], 1)
        self.assertEqual(game["questions"], MIXED_QUESTIONS)  # typed ones too
        self.assertNotIn("teacher_id", game)  # students see this

    def test_unknown_game_is_none(self):
        self.assertIsNone(store.get_game("nope"))

    def test_list_shows_only_that_teachers_games_newest_first(self):
        first = store.save_game(self.teacher_id, settings(game_name="First"), QUESTIONS)
        second = store.save_game(self.teacher_id, settings(game_name="Second"), MIXED_QUESTIONS)
        store.save_game(make_teacher("someone@example.com"), settings(), QUESTIONS)

        games = store.list_games(self.teacher_id)
        self.assertEqual([g["id"] for g in games], [second, first])
        self.assertEqual([g["question_count"] for g in games], [2, 1])
        self.assertNotIn("questions", games[0])

    def test_deleting_the_account_deletes_its_games(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        services.delete_teacher({"id": self.teacher_id, "email": "mia@example.com"})

        self.assertIsNone(store.get_game(game_id))

    def test_tables_can_be_created_twice(self):
        store.initialize_game_tables()  # the server does this on every start


class LibraryRouteTests(StoreTestCase):
    def setUp(self):
        super().setUp()
        client_context = TestClient(app)
        self.client = client_context.__enter__()
        self.addCleanup(client_context.__exit__, None, None, None)
        self.client.post(
            "/api/auth/login/",
            json={"email": "mia@example.com", "password": TEACHER_PASSWORD},
        )

    def test_anyone_can_open_a_game_by_its_link(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        with TestClient(app) as student:  # not logged in
            response = student.get(f"/api/games/{game_id}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["game"]["questions"], QUESTIONS)

    def test_missing_game_is_404_with_a_suggestion(self):
        response = self.client.get("/api/games/nope")
        self.assertEqual(response.status_code, 404)
        body = response.json()
        self.assertEqual(body["status"], "error")
        self.assertIn("suggestion", body)

    def test_library_lists_only_my_games(self):
        mine = store.save_game(self.teacher_id, settings(), QUESTIONS)
        store.save_game(make_teacher("someone@example.com"), settings(), QUESTIONS)

        response = self.client.get("/api/games")
        self.assertEqual(response.status_code, 200)
        self.assertEqual([g["id"] for g in response.json()["games"]], [mine])

    def test_deleting_a_game_removes_it_and_its_link(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        response = self.client.delete(f"/api/games/{game_id}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get("/api/games").json()["games"], [])
        self.assertEqual(self.client.get(f"/api/games/{game_id}").status_code, 404)

    def test_cannot_delete_someone_elses_game(self):
        theirs = store.save_game(make_teacher("someone@example.com"), settings(), QUESTIONS)

        response = self.client.delete(f"/api/games/{theirs}")
        self.assertEqual(response.status_code, 404)
        self.assertIsNotNone(store.get_game(theirs))

    def test_delete_needs_login(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        with TestClient(app) as anonymous:
            response = anonymous.delete(f"/api/games/{game_id}")
        self.assertEqual(response.status_code, 401)
        self.assertIsNotNone(store.get_game(game_id))

    def save_edits(self, game_id, questions, playtest_report=PASS):
        with patch("games.library_routes.run_playtest", return_value=playtest_report) as test:
            response = self.client.put(
                f"/api/games/{game_id}/questions", json={"questions": questions}
            )
        return response, test

    def test_edited_questions_become_version_2_after_passing_the_playtest(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        response, playtest = self.save_edits(game_id, MIXED_QUESTIONS)

        self.assertEqual(response.status_code, 200)
        playtest.assert_called_once()
        game = response.json()["game"]
        self.assertEqual((game["version"], game["questions"]), (2, MIXED_QUESTIONS))
        # Students' link now gets the edited version.
        self.assertEqual(store.get_game(game_id)["questions"], MIXED_QUESTIONS)

    def test_edits_that_fail_the_playtest_are_not_saved(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)

        response, _ = self.save_edits(game_id, MIXED_QUESTIONS, FAIL)

        self.assertEqual(response.status_code, 422)
        self.assertEqual(store.get_game(game_id)["version"], 1)

    def test_incomplete_questions_are_refused_before_testing(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)
        no_answer = {**QUESTIONS[0], "answer": "Not a choice"}

        for questions in ([], [no_answer]):
            response, playtest = self.save_edits(game_id, questions)
            self.assertEqual(response.status_code, 400)
            playtest.assert_not_called()

    def test_cannot_edit_someone_elses_game(self):
        theirs = store.save_game(make_teacher("someone@example.com"), settings(), QUESTIONS)

        response, playtest = self.save_edits(theirs, MIXED_QUESTIONS)

        self.assertEqual(response.status_code, 404)
        playtest.assert_not_called()
        self.assertEqual(store.get_game(theirs)["version"], 1)

    def test_library_needs_login(self):
        with TestClient(app) as anonymous:
            response = anonymous.get("/api/games")
        self.assertEqual(response.status_code, 401)

    def generate(self, playtest_report):
        with patch(
            "games.routes.generate_trivia_questions",
            side_effect=lambda *args, **kwargs: (QUESTIONS, None),
        ), patch("games.routes.run_playtest", return_value=playtest_report):
            job_id = self.client.post(
                "/api/generation-jobs/", data={"name": "Bees", "text": "Bees make honey."}
            ).json()["job_id"]
            for _ in range(200):
                job = self.client.get(f"/api/generation-jobs/{job_id}").json()
                if job["status"] != "running":
                    return job
                time.sleep(0.02)
        self.fail("job never finished")

    def test_game_that_passes_is_saved_and_survives_a_restart(self):
        job = self.generate(PASS)

        self.assertEqual(job["status"], "done")
        # A new app instance (like restarting the server) still finds the game.
        with TestClient(app) as restarted:
            game = restarted.get(f"/api/games/{job['game_id']}").json()["game"]
        self.assertEqual(game["name"], "Bees")
        self.assertEqual(game["questions"], QUESTIONS)
        self.assertEqual(len(store.list_games(self.teacher_id)), 1)

    def test_game_that_fails_its_playtest_is_not_saved(self):
        job = self.generate(FAIL)

        self.assertEqual(job["status"], "done")
        self.assertEqual(job["playtest_status"], "FAIL")
        self.assertIsNone(job["game_id"])
        self.assertEqual(store.list_games(self.teacher_id), [])


if __name__ == "__main__":
    unittest.main()
