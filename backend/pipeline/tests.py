"Developed by Kenneth Rather (EduBuild team) for CS 425 Project Part 4."

import json
from unittest.mock import patch

from unittest import TestCase

from pipeline import llm
from pipeline.orchestrator import is_good_question, run_pipeline, tidy_question
from pipeline.stages import (
    BUILDING,
    CHECKING,
    DONE,
    FAILED,
    QUEUED,
    READING,
    TESTING,
    WRITING_QUESTIONS,
    can_move,
)

# Tests never call the real AI, so they are free and always give the same result.
llm.USE_FAKE_AI = True

LESSON = "When water gets very cold, it freezes into ice. When water gets very hot, it boils and turns into steam."


class StageTests(TestCase):
    def test_normal_next_step_is_allowed(self):
        self.assertTrue(can_move(QUEUED, READING))

    def test_skipping_steps_is_blocked(self):
        self.assertFalse(can_move(QUEUED, DONE))

    def test_failed_play_test_can_go_back_for_repair(self):
        self.assertTrue(can_move(TESTING, BUILDING))

    def test_failed_is_the_end(self):
        self.assertFalse(can_move(FAILED, READING))


class FakeAITests(TestCase):
    def test_writer_gives_back_questions(self):
        reply = llm.ask("writer", "any lesson text")
        data = json.loads(reply)
        self.assertEqual(len(data["questions"]), 2)

    def test_unknown_role_is_an_error(self):
        with self.assertRaises(ValueError):
            llm.ask("chef", "hello")


class OrchestratorTests(TestCase):
    def test_lesson_becomes_checked_questions(self):
        run = run_pipeline(LESSON)
        self.assertEqual(run["step"], DONE)
        self.assertEqual(len(run["questions"]), 2)
        self.assertEqual(run["history"], [QUEUED, READING, WRITING_QUESTIONS, CHECKING, DONE])

    def test_empty_lesson_fails_right_away(self):
        run = run_pipeline("   ")
        self.assertEqual(run["step"], FAILED)
        self.assertEqual(run["error"], "The lesson is empty.")

    def test_bad_ai_answer_fails(self):
        # Pretend the AI replied with plain text instead of JSON.
        with patch("pipeline.orchestrator.llm.ask", return_value="Sorry, I can't help with that."):
            run = run_pipeline(LESSON)
        self.assertEqual(run["step"], FAILED)
        self.assertEqual(run["questions"], [])

    def test_unsupported_question_is_removed(self):
        # Pretend the verifier says question 2 is NOT in the lesson.
        verdict = json.dumps({"results": [
            {"question_number": 1, "supported": True},
            {"question_number": 2, "supported": False},
        ]})
        real_ask = llm.ask

        def fake_ask(role, prompt):
            return verdict if role == "verifier" else real_ask(role, prompt)

        with patch("pipeline.orchestrator.llm.ask", side_effect=fake_ask):
            run = run_pipeline(LESSON)
        self.assertEqual(run["step"], DONE)
        self.assertEqual(len(run["questions"]), 1)


class MonsterBattleTests(TestCase):
    """Monster Battle mixes question types; the checks depend on the type."""

    def battle_run(self, questions, grade="3"):
        writer = json.dumps({"questions": questions})
        verdict = json.dumps({"results": [
            {"question_number": n, "supported": True} for n in range(1, len(questions) + 1)
        ]})
        prompts = []

        def fake_ask(role, prompt):
            prompts.append(prompt)
            return writer if role == "writer" else verdict

        with patch("pipeline.orchestrator.llm.ask", side_effect=fake_ask):
            run = run_pipeline(LESSON, grade=grade, genre="Monster Battle")
        return run, prompts[0]

    TYPED = {"type": "type_answer", "question": "Cold water becomes?", "answer": "ice",
             "accepted_answers": ["Ice", 7, ""], "source": "it freezes into ice."}
    TRUE_FALSE = {"type": "true_false", "question": "Hot water boils.", "choices": ["True", "False"],
                  "answer": "True", "source": "it boils"}

    def test_mixed_types_are_kept(self):
        run, prompt = self.battle_run([self.TYPED, self.TRUE_FALSE])
        self.assertEqual(run["step"], DONE)
        self.assertEqual([q["type"] for q in run["questions"]], ["type_answer", "true_false"])
        self.assertEqual(run["questions"][0]["accepted_answers"], ["Ice"])  # junk removed
        self.assertIn("fill_in_blank", prompt)

    def test_young_grades_get_no_typed_questions(self):
        run, prompt = self.battle_run([self.TYPED, self.TRUE_FALSE], grade="K")
        self.assertEqual([q["type"] for q in run["questions"]], ["true_false"])
        self.assertIn('use ONLY "multiple_choice" and "true_false"', prompt)

    def test_trivia_still_uses_the_trivia_prompt(self):
        prompts = []
        real_ask = llm.ask

        def recording_ask(role, prompt):
            prompts.append(prompt)
            return real_ask(role, prompt)

        with patch("pipeline.orchestrator.llm.ask", side_effect=recording_ask):
            run = run_pipeline(LESSON)
        self.assertEqual(run["step"], DONE)
        self.assertTrue(prompts[0].startswith("You write trivia questions"))
        # Fake AI questions have no "type"; they count as multiple choice.
        self.assertEqual({q["type"] for q in run["questions"]}, {"multiple_choice"})

    def test_question_checks_by_type(self):
        self.assertTrue(is_good_question(tidy_question({"question": "Q", "choices": ["A", "B"], "answer": "A", "source": "s"})))
        self.assertFalse(is_good_question({**self.TRUE_FALSE, "choices": ["Yes", "No"], "answer": "Yes"}))
        self.assertFalse(is_good_question({**self.TYPED, "answer": "a very long typed answer"}))
        self.assertFalse(is_good_question({**self.TYPED, "type": "drawing"}))
        self.assertNotIn("choices", tidy_question({**self.TYPED, "choices": ["x"]}))
