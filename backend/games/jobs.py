"""Track games being generated, so the website can show which stage each is on.

A job runs in a background thread. The Generating page asks for its status
every second (GET /api/generation-jobs/<id>) until it is done or has failed.
Jobs live in memory only, until we have a database: restarting the backend
forgets them.
"""

import threading
import uuid

from pipeline.stages import CHECKING, READING, WRITING_QUESTIONS

# The stages the teacher sees, in order.
STAGES = [
    {"id": "reading", "label": "Reading your lesson"},
    {"id": "writing", "label": "Writing questions"},
    {"id": "checking", "label": "Checking answers against the lesson"},
    {"id": "building", "label": "Building your game"},
    {"id": "playtesting", "label": "Testing the game in a headless browser"},
]

# Pipeline steps (pipeline/stages.py) -> the stage shown to the teacher.
PIPELINE_TO_STAGE = {
    READING: "reading",
    WRITING_QUESTIONS: "writing",
    CHECKING: "checking",
}

TRY_AGAIN = (
    "This is usually a temporary problem with the AI. Wait a moment and click "
    "Try again. If it keeps happening, let the EduBuild team know."
)

# Pipeline error message -> what the teacher can do about it.
PIPELINE_SUGGESTIONS = {
    "The lesson is empty.": (
        "Upload a file that has the lesson written out in it."
    ),
    "None of the questions matched the lesson.": (
        "Make sure the file is the lesson itself, not just a title page or "
        "pictures. You can also try fewer questions or an easier difficulty."
    ),
}

GENERIC_ERROR = "Something went wrong while building your game."

# Oldest jobs are forgotten after this many, so memory doesn't keep growing.
MAX_JOBS = 50

_jobs = {}
_lock = threading.Lock()


def suggestion_for(message):
    """A next step for a pipeline error message."""
    return PIPELINE_SUGGESTIONS.get(message, TRY_AGAIN)


def create_job():
    job_id = uuid.uuid4().hex
    with _lock:
        _jobs[job_id] = {"status": "running", "stage": STAGES[0]["id"]}
        while len(_jobs) > MAX_JOBS:
            del _jobs[next(iter(_jobs))]  # dicts keep insertion order: oldest first
    return job_id


def _update(job_id, **changes):
    with _lock:
        if job_id in _jobs:
            _jobs[job_id].update(changes)


def set_stage(job_id, stage):
    _update(job_id, stage=stage)


def set_pipeline_step(job_id, step):
    """Called by the pipeline as it moves between its own steps."""
    if step in PIPELINE_TO_STAGE:
        set_stage(job_id, PIPELINE_TO_STAGE[step])


def finish(job_id, questions, playtest_id=None, playtest_status=None, game_id=None, checks=None):
    """game_id is None when the game wasn't saved (it failed its play-test).

    checks counts the questions the verifier AI fixed and removed (FR-8).
    """
    _update(
        job_id,
        status="done",
        questions=questions,
        playtest_id=playtest_id,
        playtest_status=playtest_status,
        game_id=game_id,
        checks=checks or {"fixed": 0, "removed": 0},
    )


def fail(job_id, message, suggestion):
    # The stage is left where it was, so the page can show where it failed.
    _update(job_id, status="error", message=message, suggestion=suggestion)


def get_job(job_id):
    """A copy of the job plus the stage list, or None if there's no such job."""
    with _lock:
        job = _jobs.get(job_id)
        return None if job is None else {**job, "stages": STAGES}


def start_in_background(target, *args):
    threading.Thread(target=target, args=args, daemon=True).start()
