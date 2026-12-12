"""Dylan, Tests for the saved headless-browser playtest reports."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from games import playtest


QUESTIONS = [
    {
        "question": "What does water become when it freezes?",
        "choices": ["Ice", "Steam", "Sand"],
        "answer": "Ice",
        "source": "Water freezes into ice.",
    },
    {
        "question": "What does water become when it boils?",
        "choices": ["Ice", "Steam", "Mud"],
        "answer": "Steam",
        "source": "Water boils into steam.",
    },
]

BATTLE_QUESTIONS = [
    {
        "type": "multiple_choice",
        "question": "What does water become when it freezes?",
        "choices": ["Ice", "Steam", "Sand"],
        "answer": "Ice",
        "source": "Water freezes into ice.",
    },
    {
        "type": "type_answer",
        "question": "What does water become when it boils?",
        "answer": "steam",
        "accepted_answers": ["water vapor"],
        "source": "Water boils into steam.",
    },
]


def chromium_installed():
    try:
        from playwright.sync_api import sync_playwright

        with sync_playwright() as playwright:
            return Path(playwright.chromium.executable_path).is_file()
    except Exception:
        return False


class PlaytestReportTests(unittest.TestCase):
    def setUp(self):
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.artifact_patcher = patch.object(
            playtest, "ARTIFACTS_DIR", Path(self.temporary_directory.name)
        )
        self.artifact_patcher.start()

    def tearDown(self):
        self.artifact_patcher.stop()
        self.temporary_directory.cleanup()

    def test_unknown_template_saves_a_clear_failure_report(self):
        report = playtest.run_playtest(
            playtest_id="f31fc42c7e4941938e5ce71f433cc8f4",
            template_id="tower-defense",
            title="Defense lesson",
            questions=QUESTIONS,
        )

        self.assertEqual(report["status"], "FAIL")
        self.assertFalse(report["frontend_ui_tested"])
        self.assertEqual(report["failure_summary"][0]["check"], "template_supported")
        self.assertIn("adapter", report["failure_summary"][0]["how_to_fix"])
        self.assertEqual(
            playtest.read_report(report["playtest_id"]),
            report,
        )

    def test_invalid_answer_key_is_reported_as_failure(self):
        invalid_questions = [{**QUESTIONS[0], "answer": "Water"}]

        report = playtest.run_playtest(
            playtest_id="5a7c39fc8d164e89b12db7c2554987cc",
            template_id="trivia",
            title="Invalid answer",
            questions=invalid_questions,
        )

        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(
            report["failure_summary"][0]["check"], "question_set_valid"
        )

    def test_invalid_battle_question_is_reported_as_failure(self):
        invalid_questions = [{**BATTLE_QUESTIONS[1], "answer": ""}]

        report = playtest.run_playtest(
            playtest_id="13b94ed69f314d2d9a48501f815f27fd",
            template_id="monster-battle",
            title="Invalid battle",
            questions=invalid_questions,
        )

        self.assertEqual(report["status"], "FAIL")
        self.assertEqual(
            report["failure_summary"][0]["check"], "battle_question_set_valid"
        )

    def test_invalid_report_id_is_not_read_as_a_path(self):
        self.assertIsNone(playtest.read_report("..\\..\\db.sqlite3"))

    def test_completion_checks_allow_valid_saved_questions_to_remain_unused(self):
        saved = {f"Question {number}" for number in range(1, 30)}
        played = {f"Question {number}" for number in range(1, 23)}

        self.assertTrue(playtest._played_questions_are_saved(played, saved))
        self.assertFalse(playtest._played_questions_are_saved(played | {"Unknown"}, saved))
        self.assertFalse(playtest._played_questions_are_saved(set(), saved))

    @unittest.skipUnless(
        chromium_installed(),
        "Install headless Chromium with `python -m playwright install chromium`.",
    )
    def test_trivia_template_is_played_to_completion_and_saved(self):
        report = playtest.run_playtest(
            playtest_id="1309aca0e71e42648d336a1be73b55c5",
            template_id="trivia",
            title="Water cycle",
            questions=QUESTIONS,
        )

        self.assertEqual(report["status"], "PASS")
        self.assertTrue(all(check["passed"] for check in report["checks"]))
        self.assertEqual(
            playtest.read_report(report["playtest_id"]),
            report,
        )
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "video"))
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "start"))
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "end"))

    @unittest.skipUnless(
        chromium_installed(),
        "Install headless Chromium with `python -m playwright install chromium`.",
    )
    def test_monster_battle_template_is_played_to_victory_and_saved(self):
        report = playtest.run_playtest(
            playtest_id="86d1c777a7b4470aa61b26a6f6f130d3",
            template_id="monster-battle",
            title="Water battle",
            questions=BATTLE_QUESTIONS,
        )

        self.assertEqual(report["status"], "PASS")
        self.assertTrue(all(check["passed"] for check in report["checks"]))
        self.assertIn(
            "battle_game_completed", [check["name"] for check in report["checks"]]
        )
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "video"))
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "start"))
        self.assertIsNotNone(playtest.read_artifact(report["playtest_id"], "end"))

    @unittest.skipUnless(
        chromium_installed(),
        "Install headless Chromium with `python -m playwright install chromium`.",
    )
    def test_battle_can_finish_with_saved_questions_left_unused(self):
        questions = [
            {
                **BATTLE_QUESTIONS[0],
                "question": f"Question {number}: what does water become when it freezes?",
                "source": f"Lesson source {number}: water freezes into ice.",
            }
            for number in range(1, 30)
        ]

        report = playtest.run_playtest(
            playtest_id="e1b54cefa7b74a13a08fd0d812caf3de",
            template_id="monster-battle",
            title="Long water battle",
            questions=questions,
        )

        self.assertEqual(report["status"], "PASS")
        self.assertTrue(
            next(
                check["passed"]
                for check in report["checks"]
                if check["name"] == "battle_game_completed"
            )
        )


if __name__ == "__main__":
    unittest.main()
