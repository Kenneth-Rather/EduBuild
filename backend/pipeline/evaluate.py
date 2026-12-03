"""
Developed by Kenneth Rather (EduBuild team) for CS 425.

Evaluation script for the verifier (FR-8) and the accuracy goal (NFR: at least
95% of delivered questions trace back to the source lesson).

It runs the real pipeline on sample lessons and reports, for each lesson:
how many questions were asked for and delivered, how many the verifier fixed
or removed, and how many delivered questions have a "source" sentence that
really appears in the lesson.

Run it from the backend folder:
    .venv/Scripts/python.exe -m pipeline.evaluate
    .venv/Scripts/python.exe -m pipeline.evaluate --genre "Monster Battle" --grade 2
    .venv/Scripts/python.exe -m pipeline.evaluate my_lesson.txt other_lesson.txt

This calls Claude, so it costs a little money each time (unless USE_FAKE_AI=true
in backend/.env). It is not part of the unit tests for that reason.
"""

import argparse
import sys
from pathlib import Path

from pipeline import llm
from pipeline.orchestrator import GENRES, TRIVIA, run_pipeline, source_in_lesson

SAMPLE_LESSONS = Path(__file__).resolve().parent / "eval_lessons"
TARGET = 0.95  # the accuracy NFR


def evaluate_lesson(lesson_text, grade, difficulty, num_questions, genre):
    """Run the pipeline on one lesson and count the results."""
    run = run_pipeline(
        lesson_text, grade=grade, difficulty=difficulty, num_questions=num_questions, genre=genre
    )
    questions = run["questions"]
    return {
        "error": run["error"],
        "delivered": len(questions),
        "traced": sum(1 for q in questions if source_in_lesson(q.get("source"), lesson_text)),
        "fixed": sum(1 for f in run["flags"] if f["action"] == "fixed"),
        "removed": sum(1 for f in run["flags"] if f["action"] == "removed"),
        "flags": run["flags"],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description="Measure how well questions match their lessons.")
    parser.add_argument("lessons", nargs="*", type=Path,
                        help="lesson .txt files (default: every file in pipeline/eval_lessons)")
    parser.add_argument("--genre", default=TRIVIA, choices=GENRES)
    parser.add_argument("--grade", default="3")
    parser.add_argument("--difficulty", default="Medium")
    parser.add_argument("--questions", type=int, default=5, help="questions to ask for per lesson")
    parser.add_argument("--details", action="store_true", help="also list every flagged question")
    args = parser.parse_args(argv)

    files = args.lessons or sorted(SAMPLE_LESSONS.glob("*.txt"))
    if not files:
        print("No lesson files found.")
        return 1
    if llm.USE_FAKE_AI:
        print("Note: USE_FAKE_AI is on, so these are the saved fake answers, not real results.\n")

    print(f"{args.genre}, grade {args.grade}, {args.difficulty}, {args.questions} questions per lesson\n")
    print(f"{'Lesson':<28}{'Asked':>6}{'Got':>6}{'Traced':>8}{'Fixed':>7}{'Removed':>9}")
    totals = {"asked": 0, "delivered": 0, "traced": 0, "fixed": 0, "removed": 0, "failed": 0}
    for path in files:
        result = evaluate_lesson(
            path.read_text(encoding="utf-8"), args.grade, args.difficulty, args.questions, args.genre
        )
        name = path.stem[:27]
        if result["error"]:
            totals["failed"] += 1
            print(f"{name:<28}{args.questions:>6}  FAILED: {result['error']}")
            continue
        totals["asked"] += args.questions
        for key in ("delivered", "traced", "fixed", "removed"):
            totals[key] += result[key]
        print(f"{name:<28}{args.questions:>6}{result['delivered']:>6}{result['traced']:>8}"
              f"{result['fixed']:>7}{result['removed']:>9}")
        if args.details:
            for f in result["flags"]:
                print(f"    Q{f['question_number']} {f['action']}: {f['reason']} ({f['question']})")

    print()
    if totals["delivered"] == 0:
        print("No questions were delivered, so accuracy can't be measured.")
        return 1
    rate = totals["traced"] / totals["delivered"]
    verdict = "MEETS" if rate >= TARGET else "BELOW"
    print(f"Questions delivered: {totals['delivered']} of {totals['asked']} asked for")
    print(f"Verifier fixed {totals['fixed']} and removed {totals['removed']}")
    if totals["failed"]:
        print(f"Lessons that failed to generate: {totals['failed']}")
    print(f"Source found in the lesson: {totals['traced']}/{totals['delivered']} = {rate:.0%}"
          f" ({verdict} the {TARGET:.0%} goal)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
