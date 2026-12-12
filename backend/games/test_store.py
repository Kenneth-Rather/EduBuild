"""From scratch by the EduBuild team for CS 425. Tests for saved games: games/store.py and GET /api/games."""

from contextlib import closing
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

    def test_existing_game_schema_is_migrated_without_losing_versions(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "legacy.sqlite3"
            with patch.object(database, "DATABASE_PATH", path):
                database.initialize_database()
                with closing(database.connect()) as connection:
                    with connection:
                        connection.execute(
                            """
                            INSERT INTO teachers (name, email, password_hash, created_at)
                            VALUES ('Mia', 'legacy@example.com', 'hash', '2026-01-01')
                            """
                        )
                        connection.executescript(
                            """
                            CREATE TABLE games_game (
                                id TEXT PRIMARY KEY,
                                teacher_id INTEGER NOT NULL REFERENCES teachers(id),
                                name TEXT NOT NULL,
                                genre TEXT NOT NULL,
                                template_id TEXT NOT NULL,
                                grade TEXT,
                                difficulty TEXT,
                                created_at TEXT NOT NULL
                            );
                            CREATE TABLE games_version (
                                id INTEGER PRIMARY KEY AUTOINCREMENT,
                                game_id TEXT NOT NULL REFERENCES games_game(id),
                                number INTEGER NOT NULL,
                                playtest_id TEXT,
                                created_at TEXT NOT NULL,
                                UNIQUE (game_id, number)
                            );
                            CREATE TABLE games_question (
                                id INTEGER PRIMARY KEY AUTOINCREMENT,
                                version_id INTEGER NOT NULL REFERENCES games_version(id),
                                position INTEGER NOT NULL,
                                type TEXT NOT NULL,
                                question TEXT NOT NULL,
                                question_json TEXT NOT NULL
                            );
                            INSERT INTO games_game
                                (id, teacher_id, name, genre, template_id, grade, difficulty, created_at)
                            VALUES
                                ('legacy-game', 1, 'Legacy quiz', 'Trivia', 'trivia', '4', 'Easy', '2026-01-01');
                            INSERT INTO games_version (game_id, number, created_at)
                            VALUES ('legacy-game', 1, '2026-01-01');
                            """
                        )

                store.initialize_game_tables()
                legacy_game = store.get_game("legacy-game")

        self.assertEqual(legacy_game["name"], "Legacy quiz")
        self.assertEqual(legacy_game["version"], 1)
        self.assertTrue(legacy_game["is_published"])

    def test_each_version_keeps_its_own_settings(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)
        updated_settings = {
            "game_name": "Water Battle",
            "genre": "Monster Battle",
            "template_id": "monster-battle",
            "grade": "5",
            "difficulty": "Hard",
        }

        number = store.save_new_version(
            game_id, self.teacher_id, MIXED_QUESTIONS, settings=updated_settings
        )

        self.assertEqual(number, 2)
        self.assertEqual(store.get_version(game_id, 1)["name"], "Water Quiz")
        self.assertEqual(store.get_version(game_id, 1)["genre"], "Trivia")
        latest = store.get_game(game_id)
        self.assertEqual(latest["name"], "Water Battle")
        self.assertEqual(latest["genre"], "Monster Battle")
        self.assertEqual(latest["grade"], "5")
        self.assertEqual(latest["difficulty"], "Hard")
        self.assertEqual(store.get_version(game_id, 1)["questions"], QUESTIONS)
        self.assertEqual(store.get_version(game_id, 2)["questions"], MIXED_QUESTIONS)

    def test_publication_can_be_turned_off_and_back_on(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS, "passed")

        self.assertEqual(store.set_published(game_id, self.teacher_id, False), "updated")
        self.assertFalse(store.get_game(game_id)["is_published"])
        self.assertEqual(store.set_published(game_id, self.teacher_id, True), "updated")
        self.assertTrue(store.get_game(game_id)["is_published"])

    def test_publication_cannot_be_enabled_for_a_failed_version(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS)
        with closing(database.connect()) as connection:
            with connection:
                connection.execute(
                    "UPDATE games_version SET playtest_status = 'FAIL' WHERE game_id = ?",
                    (game_id,),
                )

        self.assertEqual(
            store.set_published(game_id, self.teacher_id, True), "not_tested"
        )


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

    def test_turning_off_publication_blocks_students_but_not_the_owner(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS, "passed")

        response = self.client.put(
            f"/api/games/{game_id}/publication", json={"published": False}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(f"/api/games/{game_id}").status_code, 200)
        with TestClient(app) as student:
            unavailable = student.get(f"/api/games/{game_id}")
        self.assertEqual(unavailable.status_code, 404)
        self.assertEqual(unavailable.json()["message"], "This game isn't available.")

        enabled = self.client.put(
            f"/api/games/{game_id}/publication", json={"published": True}
        )
        self.assertEqual(enabled.status_code, 200)
        with TestClient(app) as student:
            available = student.get(f"/api/games/{game_id}")
        self.assertEqual(available.status_code, 200)

    def test_only_the_owner_can_change_publication(self):
        theirs = store.save_game(make_teacher("someone@example.com"), settings(), QUESTIONS)

        response = self.client.put(
            f"/api/games/{theirs}/publication", json={"published": False}
        )

        self.assertEqual(response.status_code, 404)
        self.assertTrue(store.get_game(theirs)["is_published"])

    def test_teacher_can_view_and_restore_an_earlier_version(self):
        game_id = store.save_game(self.teacher_id, settings(), QUESTIONS, "passed-v1")
        store.save_new_version(
            game_id,
            self.teacher_id,
            MIXED_QUESTIONS,
            playtest_id="passed-v2",
            settings={**settings(), "game_name": "Updated Water Quiz"},
        )

        versions = self.client.get(f"/api/games/{game_id}/versions")
        self.assertEqual([v["number"] for v in versions.json()["versions"]], [2, 1])
        old_version = self.client.get(f"/api/games/{game_id}/versions/1")
        self.assertEqual(old_version.status_code, 200)
        self.assertEqual(old_version.json()["game"]["questions"], QUESTIONS)

        with patch(
            "games.library_routes.run_playtest", return_value=PASS
        ) as playtest:
            restored = self.client.post(f"/api/games/{game_id}/versions/1/restore")

        self.assertEqual(restored.status_code, 200)
        playtest.assert_called_once()
        self.assertEqual(restored.json()["game"]["version"], 3)
        self.assertEqual(restored.json()["game"]["questions"], QUESTIONS)
        self.assertEqual(store.get_version(game_id, 2)["questions"], MIXED_QUESTIONS)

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
