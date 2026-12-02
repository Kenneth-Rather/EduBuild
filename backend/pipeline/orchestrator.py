"""
Developed by Kenneth Rather (EduBuild team) for CS 425 Project Part 4.

The orchestrator: runs every step of making a game, in order.

Think of it as the head chef. It doesn't do the cooking itself. It hands each
job to the right helper (or AI model), checks the result, and decides what
happens next. Matches our P3 design (Fig 5.1, the steps in order).

For the P4 prototype, the steps are: read the lesson, write questions, check
them, done. The React trivia template turns the questions into the game.
Building and play-testing the game with AI (P3 Fig 5.3) come in CS 426.
"""

import json

from pipeline import llm
from pipeline.prompts import (
    BATTLE_WRITER_PROMPT,
    NO_TYPING_RULE,
    TYPING_ALLOWED_RULE,
    VERIFIER_PROMPT,
    WRITER_PROMPT,
)
from pipeline.stages import (
    CHECKING,
    DONE,
    FAILED,
    QUEUED,
    READING,
    WRITING_QUESTIONS,
    can_move,
)


# Game genres the pipeline can write questions for.
TRIVIA = "Trivia"
MONSTER_BATTLE = "Monster Battle"
GENRES = (TRIVIA, MONSTER_BATTLE)

# Question types. Trivia only uses multiple choice; Monster Battle mixes them.
CLICK_TYPES = ("multiple_choice", "true_false")
TYPED_TYPES = ("type_answer", "fill_in_blank")
# Grades that only get clickable answers (they can't type well yet).
NO_TYPING_GRADES = ("K", "1")


def run_pipeline(
    lesson_text, grade="3", difficulty="Easy", num_questions=2, on_step=None, genre=TRIVIA
):
    """Turn lesson text into checked trivia questions. Returns a 'run' with the result and history.

    on_step (optional) is called with each new step as it starts, so the
    website can show the teacher which step generation is on.
    """
    run = {
        "step": QUEUED,       # the step we are on right now
        "history": [QUEUED],  # every step this run went through, in order
        "questions": [],
        "error": None,
    }

    def move_to(run, next_step):
        _move_to(run, next_step)
        if on_step is not None:
            on_step(next_step)

    # Step 1: read the lesson.
    move_to(run, READING)
    if not lesson_text.strip():
        return fail(run, "The lesson is empty.")

    # Step 2: the writer AI turns the lesson into questions.
    move_to(run, WRITING_QUESTIONS)
    prompt = writer_prompt(genre, lesson_text, grade, difficulty, num_questions)
    try:
        questions = json.loads(llm.ask("writer", prompt))["questions"]
    except (ValueError, KeyError, TypeError):
        return fail(run, "The writer AI's answer was not in the right format.")
    if not isinstance(questions, list):
        return fail(run, "The writer AI's answer was not in the right format.")
    questions = [tidy_question(q) for q in questions]
    if genre == MONSTER_BATTLE and str(grade) in NO_TYPING_GRADES:
        # Young students can't type: drop any typed question the AI slipped in.
        questions = [q for q in questions if q.get("type") not in TYPED_TYPES]
    if not questions or not all(is_good_question(q) for q in questions):
        return fail(run, "The writer AI's questions were missing parts.")

    # Step 3: the verifier AI checks each question against the lesson.
    # Only questions it says are supported by the lesson are kept.
    move_to(run, CHECKING)
    numbered = "\n".join(f"{n}. {json.dumps(q)}" for n, q in enumerate(questions, start=1))
    prompt = VERIFIER_PROMPT.format(lesson=lesson_text, questions=numbered)
    try:
        results = json.loads(llm.ask("verifier", prompt))["results"]
        supported = {r["question_number"] for r in results if r["supported"]}
    except (ValueError, KeyError, TypeError):
        return fail(run, "The verifier AI's answer was not in the right format.")
    run["questions"] = [q for n, q in enumerate(questions, start=1) if n in supported]
    if not run["questions"]:
        return fail(run, "None of the questions matched the lesson.")

    move_to(run, DONE)
    return run


def writer_prompt(genre, lesson_text, grade, difficulty, num_questions):
    """The writer AI's instructions for this genre, with the blanks filled in."""
    if genre == MONSTER_BATTLE:
        typing_rule = NO_TYPING_RULE if str(grade) in NO_TYPING_GRADES else TYPING_ALLOWED_RULE
        return BATTLE_WRITER_PROMPT.format(
            lesson=lesson_text,
            grade=grade,
            difficulty=difficulty,
            num_questions=num_questions,
            typing_rule=typing_rule,
        )
    return WRITER_PROMPT.format(
        lesson=lesson_text, grade=grade, difficulty=difficulty, num_questions=num_questions
    )


def tidy_question(q):
    """Fill in defaults: no "type" means multiple choice (that's what Trivia writes).
    Typed questions always get an accepted_answers list and no choices."""
    if not isinstance(q, dict):
        return q
    q = {**q, "type": q.get("type") or "multiple_choice"}
    if q["type"] in TYPED_TYPES:
        q.pop("choices", None)
        extra = q.get("accepted_answers")
        q["accepted_answers"] = [a for a in extra if isinstance(a, str) and a.strip()] if isinstance(extra, list) else []
    return q


def is_good_question(q):
    """A question needs its parts for its type.

    Clickable types need choices, and the answer must be one of them (true/false
    choices are exactly True and False). Typed types need a short answer.
    """
    if not isinstance(q, dict) or not all(q.get(p) for p in ("question", "answer", "source")):
        return False
    if q.get("type", "multiple_choice") in CLICK_TYPES:
        choices = q.get("choices")
        if not isinstance(choices, list) or len(choices) < 2 or q["answer"] not in choices:
            return False
        return q.get("type") != "true_false" or sorted(choices) == ["False", "True"]
    if q.get("type") in TYPED_TYPES:
        return isinstance(q["answer"], str) and len(q["answer"].split()) <= 3
    return False  # an unknown type


def _move_to(run, next_step):
    """Move the run to its next step, but only if stages.py says that move is allowed."""
    if not can_move(run["step"], next_step):
        raise ValueError(f"Not allowed to go from {run['step']} to {next_step}")
    run["step"] = next_step
    run["history"].append(next_step)


def fail(run, message):
    """Stop the run, mark it FAILED, and save the reason."""
    run["error"] = message
    _move_to(run, FAILED)
    return run