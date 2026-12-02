"""Business logic for turning uploaded lesson text into trivia questions.

This connects the API layer to the AI pipeline (the orchestrator in backend/pipeline).
"""

from pipeline.orchestrator import run_pipeline

# How many questions the writer AI is asked for, unless the teacher picks a
# number on Create Game. The verifier may drop some that the lesson doesn't
# support, so a game can end up with fewer.
NUM_QUESTIONS = 5
MIN_QUESTIONS = 1
MAX_QUESTIONS = 20


def generate_trivia_questions(
    text, grade="3", difficulty="Easy", num_questions=NUM_QUESTIONS, on_step=None
):
    """Run the AI pipeline on the lesson text.

    Returns (questions, error). On success, error is None. If the pipeline
    fails (for example, the AI's answer was in the wrong format), questions
    is an empty list and error explains what went wrong.
    """
    run = run_pipeline(
        text,
        grade=grade,
        difficulty=difficulty,
        num_questions=num_questions,
        on_step=on_step,
    )
    return run["questions"], run["error"]

"""Service for generating trivia questions."""