"""Outside source, Business logic for turning uploaded lesson text into game questions.

This connects the API layer to the AI pipeline (the orchestrator in backend/pipeline).
"""

from pipeline.orchestrator import GENRES, MONSTER_BATTLE, TRIVIA, run_pipeline  # noqa: F401

# How many questions the writer AI is asked for, unless the teacher picks a
# number on Create Game. The verifier fixes questions the lesson doesn't
# support, but drops ones it can't fix, so a game can end up with fewer.
NUM_QUESTIONS = 5
MIN_QUESTIONS = 1
MAX_QUESTIONS = 20
# Monster Battle always asks for this many: players answer a question for every
# dodge and every attack across 5 waves, so fewer questions would repeat a lot.
# Not limited by MAX_QUESTIONS, which is the most a teacher can pick for trivia.
BATTLE_NUM_QUESTIONS = 30


def generate_trivia_questions(
    text,
    grade="3",
    difficulty="Easy",
    num_questions=NUM_QUESTIONS,
    on_step=None,
    genre=TRIVIA,
    flags=None,
):
    """Run the AI pipeline on the lesson text.

    Returns (questions, error). On success, error is None. If the pipeline
    fails (for example, the AI's answer was in the wrong format), questions
    is an empty list and error explains what went wrong.

    If flags is a list, the questions the verifier flagged (and whether each
    was fixed or removed) are added to it.
    """
    run = run_pipeline(
        text,
        grade=grade,
        difficulty=difficulty,
        num_questions=num_questions,
        on_step=on_step,
        genre=genre,
    )
    if flags is not None:
        flags.extend(run["flags"])
    return run["questions"], run["error"]

"""Service for generating trivia questions."""