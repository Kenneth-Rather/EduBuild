"Developed by Kenneth Rather (EduBuild team) for CS 425 Project Part 4."

import json
from unittest.mock import patch

from unittest import TestCase

from pipeline import llm
from pipeline.orchestrator import (
    MAX_FIX_ROUNDS,
    is_good_question,
    run_pipeline,
    source_in_lesson,
    tidy_question,
)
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
        self.assertEqual(run["flags"], [{
            "question_number": 2,
            "question": "What does water turn into when it boils?",
            "reason": "The lesson doesn't support this question.",
            "action": "removed",
        }])


class VerifierFixTests(TestCase):
    """FR-8: the verifier fixes unsupported questions instead of only removing them."""

    GOOD_FIX = {
        "type": "multiple_choice",
        "question": "What happens to very hot water?",
        "choices": ["It freezes", "It boils"],
        "answer": "It boils",
        "source": "When water gets very hot, it boils and turns into steam.",
    }

    def run_with_verifier(self, *replies):
        """Run the pipeline. The verifier gives these replies in order (dicts become JSON)."""
        replies = list(replies)
        prompts = []
        real_ask = llm.ask

        def fake_ask(role, prompt):
            if role != "verifier":
                return real_ask(role, prompt)
            prompts.append(prompt)
            reply = replies.pop(0)
            return reply if isinstance(reply, str) else json.dumps(reply)

        with patch("pipeline.orchestrator.llm.ask", side_effect=fake_ask):
            run = run_pipeline(LESSON)
        self.assertEqual(replies, [], "the verifier was asked fewer times than expected")
        return run, prompts

    SECOND_FIX = {
        "type": "multiple_choice",
        "question": "What does very hot water turn into?",
        "choices": ["Ice", "Steam"],
        "answer": "Steam",
        "source": "When water gets very hot, it boils and turns into steam.",
    }

    def flag_q2(self, fix, reason="The answer is wrong."):
        return {"results": [
            {"question_number": 1, "supported": True},
            {"question_number": 2, "supported": False, "reason": reason, "fixed_question": fix},
        ]}

    def rejected(self, fix=None):
        return {"results": [{"question_number": 1, "supported": False, "fixed_question": fix}]}

    def accepted(self):
        return {"results": [{"question_number": 1, "supported": True}]}

    def test_good_fix_is_kept_in_place_and_marked(self):
        run, prompts = self.run_with_verifier(
            self.flag_q2(self.GOOD_FIX),
            {"results": [{"question_number": 1, "supported": True}]},
        )
        self.assertEqual(run["step"], DONE)
        self.assertEqual(len(run["questions"]), 2)
        fixed = run["questions"][1]
        self.assertEqual(fixed["question"], "What happens to very hot water?")
        self.assertTrue(fixed["ai_fixed"])
        self.assertEqual(fixed["ai_fix_reason"], "The answer is wrong.")
        self.assertNotIn("ai_fixed", run["questions"][0])
        self.assertEqual(run["flags"][0]["action"], "fixed")
        # The second check only sees the fix.
        self.assertIn("What happens to very hot water?", prompts[1])
        self.assertNotIn("What does water turn into when it freezes?", prompts[1])

    def test_question_rejected_every_round_is_removed(self):
        run, prompts = self.run_with_verifier(
            self.flag_q2(self.GOOD_FIX),
            *[self.rejected() for _ in range(MAX_FIX_ROUNDS)],
        )
        self.assertEqual(len(prompts), 1 + MAX_FIX_ROUNDS)
        self.assertEqual(len(run["questions"]), 1)
        self.assertEqual(run["flags"][0]["action"], "removed")

    def test_rejected_fix_is_rewritten_again_until_accepted(self):
        run, prompts = self.run_with_verifier(
            self.flag_q2(self.GOOD_FIX),
            self.rejected(self.SECOND_FIX),
            self.accepted(),
        )
        self.assertEqual(run["step"], DONE)
        self.assertEqual(len(prompts), 3)
        self.assertEqual(run["questions"][1]["question"], "What does very hot water turn into?")
        self.assertTrue(run["questions"][1]["ai_fixed"])
        self.assertEqual(run["questions"][1]["ai_fix_reason"], "The answer is wrong.")
        self.assertEqual(run["flags"][0]["action"], "fixed")
        self.assertIn("What does very hot water turn into?", prompts[2])

    def test_question_with_no_usable_fix_is_sent_back_for_a_rewrite(self):
        run, prompts = self.run_with_verifier(
            self.flag_q2(None),
            self.rejected(self.GOOD_FIX),
            self.accepted(),
        )
        self.assertEqual(len(prompts), 3)
        self.assertIn("What does water turn into when it boils?", prompts[1])
        self.assertEqual(run["questions"][1]["question"], "What happens to very hot water?")
        self.assertEqual(run["flags"][0]["action"], "fixed")

    def test_rejected_question_is_never_kept_unchanged(self):
        run, prompts = self.run_with_verifier(
            self.flag_q2(None),
            *[self.accepted() for _ in range(MAX_FIX_ROUNDS)],
        )
        self.assertEqual(len(prompts), 1 + MAX_FIX_ROUNDS)
        self.assertEqual(len(run["questions"]), 1)
        self.assertEqual(run["flags"][0]["action"], "removed")

    def test_bad_recheck_reply_tries_again_and_keeps_the_game(self):
        run, _ = self.run_with_verifier(
            self.flag_q2(self.GOOD_FIX),
            "not json",
            self.accepted(),
        )
        self.assertEqual(run["step"], DONE)
        self.assertEqual(len(run["questions"]), 2)
        self.assertEqual(run["flags"][0]["action"], "fixed")

    def test_unusable_fixes_are_never_kept(self):
        unusable = [
            None,
            {**self.GOOD_FIX, "source": "Water is made of hydrogen."},  # not in the lesson
            {**self.GOOD_FIX, "type": "true_false"},                    # different type
            {**self.GOOD_FIX, "answer": "It melts"},                    # answer not a choice
            "rewrite it yourself",
        ]
        for fix in unusable:
            with self.subTest(fix=fix):
                run, prompts = self.run_with_verifier(
                    self.flag_q2(fix),
                    *[self.rejected(fix) for _ in range(MAX_FIX_ROUNDS)],
                )
                self.assertEqual(len(prompts), 1 + MAX_FIX_ROUNDS)
                self.assertEqual(len(run["questions"]), 1)
                self.assertEqual(run["flags"][0]["action"], "removed")

    def test_missing_result_counts_as_unsupported(self):
        run, _ = self.run_with_verifier(
            {"results": [{"question_number": "1", "supported": True}]},
            *[self.rejected() for _ in range(MAX_FIX_ROUNDS)],
        )
        self.assertEqual(len(run["questions"]), 1)
        self.assertEqual(run["flags"][0]["question_number"], 2)

    def test_reply_without_supported_fails(self):
        run, _ = self.run_with_verifier({"results": [{"question_number": 1}]})
        self.assertEqual(run["step"], FAILED)
        self.assertEqual(run["error"], "The verifier AI's answer was not in the right format.")

    def test_made_up_source_gets_a_note_for_the_verifier(self):
        made_up = {"question": "What color is ice?", "choices": ["Blue", "Red"],
                   "answer": "Blue", "source": "Ice is always blue."}
        writer = json.dumps({"questions": [made_up]})
        prompts = []

        def fake_ask(role, prompt):
            prompts.append(prompt)
            return writer if role == "writer" else json.dumps(
                {"results": [{"question_number": 1, "supported": True}]})

        with patch("pipeline.orchestrator.llm.ask", side_effect=fake_ask):
            run_pipeline(LESSON)
        self.assertIn("NOTE: this source was not found in the lesson", prompts[1])

    def test_source_check_ignores_case_punctuation_and_spacing(self):
        self.assertTrue(source_in_lesson("when water gets VERY cold,  it freezes into ice", LESSON))
        self.assertTrue(source_in_lesson("it boils", LESSON))
        self.assertFalse(source_in_lesson("it boil", LESSON))  # whole words only
        self.assertFalse(source_in_lesson("Ice is blue.", LESSON))
        self.assertFalse(source_in_lesson("", LESSON))
        self.assertFalse(source_in_lesson(None, LESSON))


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
