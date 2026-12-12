"""Dylan, Headless browser playtests for backend-supported game templates."""

import json
import os
import tempfile
import uuid
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path


ARTIFACTS_DIR = Path(
    os.environ.get(
        "EDUBUILD_ARTIFACTS_DIR",
        str(Path(__file__).resolve().parents[1] / "artifacts"),
    )
)

MONSTER_BATTLE_HITS_PER_WAVE = (3, 5, 5, 4, 5)


def _game_data(title: str, questions: list[dict]) -> str:
    data = json.dumps(
        {"title": title, "questions": questions},
        ensure_ascii=True,
    )
    for character, escaped in (
        ("<", "\\u003c"),
        (">", "\\u003e"),
        ("&", "\\u0026"),
        ("\u2028", "\\u2028"),
        ("\u2029", "\\u2029"),
    ):
        data = data.replace(character, escaped)
    return data


def _trivia_test_page(title: str, questions: list[dict]) -> str:
    """Render a safe, browser-playable trivia contract for the test agent."""
    data = _game_data(title, questions)
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>EduBuild browser playtest</title>
  <style>
    body {{ font: 18px system-ui, sans-serif; margin: 3rem auto; max-width: 48rem; padding: 0 1rem; }}
    button {{ cursor: pointer; display: block; font: inherit; margin: .75rem 0; padding: .7rem 1rem; }}
    #screen {{ min-height: 20rem; }}
  </style>
</head>
<body>
  <main id="screen" aria-live="polite"></main>
  <script>
    const game = {data};
    const screen = document.querySelector("#screen");
    let questionIndex = -1;
    let answered = false;
    let score = 0;
    const shownQuestions = [];

    function addText(parent, tag, text, className) {{
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      parent.append(element);
      return element;
    }}

    function showStart() {{
      screen.replaceChildren();
      addText(screen, "h1", game.title, "game-title");
      addText(screen, "p", `${{game.questions.length}} questions`);
      const start = addText(screen, "button", "Start");
      start.type = "button";
      start.addEventListener("click", () => {{
        questionIndex = 0;
        score = 0;
        shownQuestions.length = 0;
        showQuestion();
      }});
    }}

    function showQuestion() {{
      const question = game.questions[questionIndex];
      answered = false;
      screen.replaceChildren();
      addText(screen, "p", `Question ${{questionIndex + 1}} of ${{game.questions.length}}`);
      addText(screen, "h2", question.question, "game-question");
      const choices = document.createElement("div");
      choices.className = "game-choices";
      for (const choice of question.choices) {{
        const button = addText(choices, "button", choice, "game-choice");
        button.type = "button";
        button.addEventListener("click", () => {{
          if (answered) return;
          answered = true;
          shownQuestions.push(question.question);
          const correct = choice === question.answer;
          if (correct) score += 1;
          addText(screen, "p", correct ? "Correct!" : "Incorrect.", "game-feedback");
          const next = addText(
            screen,
            "button",
            questionIndex + 1 < game.questions.length ? "Next question" : "Finish game",
            "game-next"
          );
          next.type = "button";
          next.addEventListener("click", () => {{
            if (questionIndex + 1 < game.questions.length) {{
              questionIndex += 1;
              showQuestion();
            }} else {{
              showEnd();
            }}
          }});
        }});
      }}
      screen.append(choices);
    }}

    function showEnd() {{
      screen.replaceChildren();
      addText(screen, "h1", "Game complete", "game-end");
      addText(screen, "p", `Score: ${{score}} / ${{game.questions.length}}`, "game-score");
      const review = document.createElement("ol");
      review.className = "game-review";
      for (const question of shownQuestions) {{
        addText(review, "li", question, "game-review-question");
      }}
      screen.append(review);
    }}

    showStart();
  </script>
</body>
</html>"""


def _monster_battle_test_page(title: str, questions: list[dict]) -> str:
    """Render a browser-playable battle flow for the test agent."""
    data = _game_data(title, questions)
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>EduBuild Monster Battle playtest</title>
  <style>
    body {{ font: 18px system-ui, sans-serif; margin: 3rem auto; max-width: 48rem; padding: 0 1rem; }}
    button {{ cursor: pointer; display: block; font: inherit; margin: .75rem 0; padding: .7rem 1rem; }}
    input {{ font: inherit; padding: .5rem; }}
    #screen {{ min-height: 20rem; }}
  </style>
</head>
<body>
  <main id="screen" aria-live="polite"></main>
  <script>
    const game = {data};
    const screen = document.querySelector("#screen");
    const waveLengths = {json.dumps(MONSTER_BATTLE_HITS_PER_WAVE)};
    let hitCount = 0;

    function addText(parent, tag, text, className) {{
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      parent.append(element);
      return element;
    }}

    function showStart() {{
      screen.replaceChildren();
      addText(screen, "h1", game.title, "game-title");
      addText(screen, "p", "Monster Battle");
      const start = addText(screen, "button", "Start");
      start.type = "button";
      start.addEventListener("click", () => {{
        hitCount = 0;
        showQuestion();
      }});
    }}

    function showQuestion() {{
      if (hitCount === waveLengths.reduce((total, count) => total + count, 0)) {{
        screen.replaceChildren();
        addText(screen, "h1", "Victory!", "game-end");
        addText(screen, "p", "You beat every wave and the boss!");
        return;
      }}

      let wave = 0;
      let hitsInWave = hitCount;
      while (hitsInWave >= waveLengths[wave]) {{
        hitsInWave -= waveLengths[wave];
        wave += 1;
      }}
      const question = game.questions[hitCount % game.questions.length];
      screen.replaceChildren();
      addText(screen, "p", `Wave ${{wave + 1}} of ${{waveLengths.length}}`);
      addText(screen, "h2", question.question, "game-question");
      if (question.type === "type_answer" || question.type === "fill_in_blank") {{
        const answer = document.createElement("input");
        answer.className = "game-answer";
        answer.setAttribute("aria-label", "Your answer");
        screen.append(answer);
        const attack = addText(screen, "button", "Attack!");
        attack.type = "button";
        attack.addEventListener("click", () => {{
          if (answer.value.trim()) showHit(question, answer.value);
        }});
        answer.addEventListener("keydown", (event) => {{
          if (event.key === "Enter" && answer.value.trim()) {{
            showHit(question, answer.value);
          }}
        }});
      }} else {{
        for (const choice of question.choices) {{
          const button = addText(screen, "button", choice, "game-choice");
          button.type = "button";
          button.addEventListener("click", () => showHit(question, choice));
        }}
      }}
    }}

    function showHit(question, answer) {{
      const correct = question.type === "type_answer" || question.type === "fill_in_blank"
        ? [question.answer, ...(question.accepted_answers || [])]
            .some((accepted) => accepted.trim().toLowerCase() === answer.trim().toLowerCase())
        : answer === question.answer;
      screen.replaceChildren();
      addText(screen, "p", question.question, "game-question");
      addText(screen, "p", correct ? "Hit!" : "Incorrect.", "game-feedback");
      const next = addText(screen, "button", "Keep fighting", "game-next");
      next.type = "button";
      next.addEventListener("click", () => {{
        hitCount += 1;
        showQuestion();
      }});
    }}

    showStart();
  </script>
</body>
</html>"""


def _failure_guidance(check_name: str) -> str:
    guidance = {
        "template_supported": (
            "Implement and register a Playwright adapter for this game template."
        ),
        "question_set_valid": (
            "Regenerate or edit the game so every question has a non-empty prompt, "
            "choices, and an answer that matches one of its choices."
        ),
        "battle_question_set_valid": (
            "Regenerate the battle questions so each has a prompt, source, answer, "
            "and valid choices or a short typed answer."
        ),
        "start_screen_without_console_errors": (
            "Inspect the recorded browser error details and fix the template startup error."
        ),
        "trivia_game_completed": (
            "Check the question navigation and terminal-state transition in the template."
        ),
        "end_screen_matches_played_questions": (
            "Check that the completion screen reviews the questions played in this run."
        ),
        "browser_started": (
            "Install the Playwright Chromium browser with `python -m playwright install chromium`."
        ),
        "battle_game_completed": (
            "Inspect the battle question flow and wave progression in the game template."
        ),
    }
    return guidance.get(
        check_name, "Inspect the failed check details and correct the game template."
    )


def _played_questions_are_saved(played_questions, saved_questions):
    """Require a non-empty run whose played prompts belong to the saved set."""
    return bool(played_questions) and set(played_questions).issubset(saved_questions)


def run_playtest(
    *,
    playtest_id: str,
    template_id: str,
    title: str,
    questions: list[dict],
    generation_job_id: str | None = None,
) -> dict:
    """Test whether a saved question set can complete its registered game flow."""
    try:
        normalized_id = uuid.UUID(playtest_id).hex
    except (ValueError, AttributeError):
        normalized_id = uuid.uuid4().hex

    artifact_dir = ARTIFACTS_DIR / "playtests"
    artifact_dir.mkdir(parents=True, exist_ok=True)
    stem = f"playtest-{normalized_id}"
    report_path = artifact_dir / f"{stem}-report.json"
    video_path = artifact_dir / f"{stem}.webm"
    start_path = artifact_dir / f"{stem}-start.png"
    end_path = artifact_dir / f"{stem}-end.png"
    checks: list[dict] = []
    browser_errors: list[str] = []
    started_at = datetime.now(timezone.utc).isoformat()

    def check(name: str, passed: bool, details: str = ""):
        checks.append(
            {
                "name": name,
                "passed": passed,
                "details": details,
                "how_to_fix": "" if passed else _failure_guidance(name),
            }
        )

    if template_id not in {"trivia", "monster-battle"}:
        check(
            "template_supported",
            False,
            f"No playable test adapter is registered for template '{template_id}'.",
        )
    else:
        valid_trivia_questions = (
            isinstance(questions, list)
            and bool(questions)
            and all(
                isinstance(question, dict)
                and isinstance(question.get("question"), str)
                and bool(question["question"].strip())
                and isinstance(question.get("choices"), list)
                and len(question["choices"]) >= 2
                and all(isinstance(choice, str) and choice for choice in question["choices"])
                and len(set(question["choices"])) == len(question["choices"])
                and isinstance(question.get("answer"), str)
                and question["answer"] in question["choices"]
                for question in questions
            )
        )
        valid_battle_questions = (
            isinstance(questions, list)
            and bool(questions)
            and all(
                isinstance(question, dict)
                and isinstance(question.get("question"), str)
                and bool(question["question"].strip())
                and isinstance(question.get("source"), str)
                and bool(question["source"].strip())
                and isinstance(question.get("answer"), str)
                and bool(question["answer"].strip())
                and (
                    (
                        question.get("type", "multiple_choice")
                        in {"multiple_choice", "true_false"}
                        and isinstance(question.get("choices"), list)
                        and len(question["choices"]) >= 2
                        and all(
                            isinstance(choice, str) and choice
                            for choice in question["choices"]
                        )
                        and len(set(question["choices"])) == len(question["choices"])
                        and question["answer"] in question["choices"]
                        and (
                            question.get("type") != "true_false"
                            or set(question["choices"]) == {"True", "False"}
                        )
                    )
                    or (
                        question.get("type") in {"type_answer", "fill_in_blank"}
                        and len(question["answer"].split()) <= 3
                        and (
                            "accepted_answers" not in question
                            or (
                                isinstance(question["accepted_answers"], list)
                                and all(
                                    isinstance(answer, str)
                                    for answer in question["accepted_answers"]
                                )
                            )
                        )
                    )
                )
                for question in questions
            )
        )
        valid_questions = (
            valid_trivia_questions if template_id == "trivia" else valid_battle_questions
        )
        check_name = (
            "question_set_valid"
            if template_id == "trivia"
            else "battle_question_set_valid"
        )
        check(
            check_name,
            valid_questions,
            ""
            if valid_questions
            else "Questions must have a prompt, source, and valid answer format for this game.",
        )

        if valid_questions:
            video_dir = Path(
                tempfile.mkdtemp(prefix=f".{stem}-", dir=artifact_dir)
            )
            try:
                from playwright.sync_api import Error as PlaywrightError
                from playwright.sync_api import sync_playwright

                playwright = sync_playwright().start()
                browser = None
                context = None
                try:
                    browser = playwright.chromium.launch(headless=True)
                    context = browser.new_context(
                        viewport={"width": 1280, "height": 900},
                        record_video_dir=str(video_dir),
                        record_video_size={"width": 1280, "height": 900},
                    )
                    page = context.new_page()
                    page.on(
                        "console",
                        lambda message: browser_errors.append(message.text)
                        if message.type == "error"
                        else None,
                    )
                    page.on("pageerror", lambda error: browser_errors.append(str(error)))
                    test_page = (
                        _trivia_test_page(title, questions)
                        if template_id == "trivia"
                        else _monster_battle_test_page(title, questions)
                    )
                    page.set_content(test_page, wait_until="load")
                    page.get_by_role("button", name="Start", exact=True).wait_for(
                        state="visible", timeout=5000
                    )
                    page.get_by_role("heading", name=title, exact=True).wait_for(
                        state="visible"
                    )
                    page.screenshot(path=str(start_path), full_page=True)
                    check(
                        "start_screen_without_console_errors",
                        not browser_errors,
                        "; ".join(browser_errors),
                    )

                    expected_questions = {
                        question["question"]: question for question in questions
                    }
                    unique_questions = len(expected_questions) == len(questions)
                    check(
                        "saved_questions_are_unambiguous",
                        unique_questions,
                        ""
                        if unique_questions
                        else "Question prompts must be unique so each shown question maps to one answer key.",
                    )

                    if unique_questions and not browser_errors and template_id == "trivia":
                        page.get_by_role("button", name="Start", exact=True).click()
                        played_questions = []
                        for question_number in range(len(questions)):
                            question = page.locator(".game-question").inner_text()
                            saved_question = expected_questions.get(question)
                            check(
                                f"question_{question_number + 1}_is_saved",
                                saved_question is not None,
                                ""
                                if saved_question
                                else f"The game displayed a question missing from the saved set: {question}",
                            )
                            if saved_question is None:
                                break

                            options = page.locator(".game-choice")
                            shown_choices = [
                                options.nth(index).inner_text()
                                for index in range(options.count())
                            ]
                            choices_match = Counter(shown_choices) == Counter(
                                saved_question["choices"]
                            )
                            check(
                                f"question_{question_number + 1}_choices_match_saved_set",
                                choices_match,
                                ""
                                if choices_match
                                else f"Displayed answer choices differ from the saved set: {question}",
                            )
                            if not choices_match:
                                break

                            answer = saved_question["answer"]
                            answer_is_present = answer in shown_choices
                            check(
                                f"question_{question_number + 1}_answer_key_available",
                                answer_is_present,
                                ""
                                if answer_is_present
                                else f"Correct answer is missing from the displayed choices: {question}",
                            )
                            if not answer_is_present:
                                break

                            page.get_by_role("button", name=answer, exact=True).click()
                            page.get_by_text("Correct!", exact=True).wait_for(
                                state="visible", timeout=3000
                            )
                            played_questions.append(question)
                            next_label = (
                                "Next question"
                                if question_number + 1 < len(questions)
                                else "Finish game"
                            )
                            page.get_by_role(
                                "button", name=next_label, exact=True
                            ).click()

                        reached_end = (
                            _played_questions_are_saved(
                                played_questions, expected_questions
                            )
                            and page.get_by_role(
                                "heading", name="Game complete", exact=True
                            ).is_visible()
                        )
                        check(
                            "trivia_game_completed",
                            reached_end,
                            ""
                            if reached_end
                            else "The game did not display every saved question and reach its completion screen.",
                        )
                        if reached_end:
                            review = [
                                page.locator(".game-review-question")
                                .nth(index)
                                .inner_text()
                                for index in range(
                                    page.locator(".game-review-question").count()
                                )
                            ]
                            check(
                                "end_screen_matches_played_questions",
                                Counter(review)
                                == Counter(played_questions),
                                ""
                                if Counter(review) == Counter(played_questions)
                                else "End-screen review does not match the saved questions.",
                            )
                            page.screenshot(path=str(end_path), full_page=True)
                    elif unique_questions and not browser_errors:
                        page.get_by_role("button", name="Start", exact=True).click()
                        seen_questions = set()
                        for hit_number in range(sum(MONSTER_BATTLE_HITS_PER_WAVE)):
                            question = questions[hit_number % len(questions)]
                            displayed_question = page.locator(".game-question").inner_text()
                            matches_question = displayed_question == question["question"]
                            check(
                                f"battle_hit_{hit_number + 1}_question_is_saved",
                                matches_question,
                                ""
                                if matches_question
                                else f"The battle displayed an unexpected question: {displayed_question}",
                            )
                            if not matches_question:
                                break
                            seen_questions.add(displayed_question)

                            if question.get("type") in {"type_answer", "fill_in_blank"}:
                                answer = question["answer"]
                                if (
                                    hit_number >= len(questions)
                                    and question.get("accepted_answers")
                                ):
                                    answer = question["accepted_answers"][0]
                                page.get_by_role("textbox", name="Your answer").fill(
                                    answer
                                )
                                page.get_by_role("button", name="Attack!").click()
                            else:
                                page.get_by_role(
                                    "button", name=question["answer"], exact=True
                                ).click()
                            page.get_by_text("Hit!", exact=True).wait_for(
                                state="visible", timeout=3000
                            )
                            page.get_by_role(
                                "button", name="Keep fighting", exact=True
                            ).click()

                        completed = (
                            _played_questions_are_saved(
                                seen_questions, expected_questions
                            )
                            and page.get_by_role(
                                "heading", name="Victory!", exact=True
                            ).is_visible()
                        )
                        check(
                            "battle_game_completed",
                            completed,
                            ""
                            if completed
                            else "The battle did not finish its simulated turns and reach its victory screen.",
                        )
                        if completed:
                            page.screenshot(path=str(end_path), full_page=True)

                    check(
                        "no_uncaught_browser_errors",
                        not browser_errors,
                        "; ".join(browser_errors),
                    )
                except Exception as error:
                    browser_errors.append(str(error))
                    check("browser_playtest_completed", False, str(error))
                finally:
                    if context is not None:
                        try:
                            context.close()
                        except Exception as error:
                            check("browser_resources_closed", False, str(error))
                    if browser is not None:
                        try:
                            browser.close()
                        except Exception as error:
                            check("browser_resources_closed", False, str(error))
                    try:
                        playwright.stop()
                    except Exception as error:
                        check("browser_resources_closed", False, str(error))

                videos = list(video_dir.glob("*.webm"))
                if videos:
                    videos[0].replace(video_path)
            except Exception as error:
                check("browser_started", False, str(error))
            finally:
                for temporary_file in video_dir.iterdir():
                    temporary_file.unlink(missing_ok=True)
                video_dir.rmdir()

    passed = bool(checks) and all(item["passed"] for item in checks)
    artifact_urls = {
        "video": f"/api/playtests/{normalized_id}/artifacts/video"
        if video_path.is_file()
        else None,
        "start_screenshot": f"/api/playtests/{normalized_id}/artifacts/start"
        if start_path.is_file()
        else None,
        "end_screenshot": f"/api/playtests/{normalized_id}/artifacts/end"
        if end_path.is_file()
        else None,
        "report": f"/api/playtests/{normalized_id}",
    }
    report = {
        "playtest_id": normalized_id,
        "generation_job_id": generation_job_id,
        "template_id": template_id,
        "test_scope": "backend_playability_harness",
        "frontend_ui_tested": False,
        "title": title,
        "status": "PASS" if passed else "FAIL",
        "started_at": started_at,
        "completed_at": datetime.now(timezone.utc).isoformat(),
        "question_count": len(questions) if isinstance(questions, list) else 0,
        "checks": checks,
        "failure_summary": [
            {"check": item["name"], "details": item["details"], "how_to_fix": item["how_to_fix"]}
            for item in checks
            if not item["passed"]
        ],
        "browser_errors": browser_errors,
        "artifacts": artifact_urls,
    }
    report_path.write_text(
        json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return report


def read_report(playtest_id: str) -> dict | None:
    try:
        normalized_id = uuid.UUID(playtest_id).hex
    except (ValueError, AttributeError):
        return None
    report_path = ARTIFACTS_DIR / "playtests" / f"playtest-{normalized_id}-report.json"
    if not report_path.is_file():
        return None
    return json.loads(report_path.read_text(encoding="utf-8"))


def read_artifact(playtest_id: str, artifact_type: str) -> Path | None:
    report = read_report(playtest_id)
    if report is None:
        return None
    suffix_by_type = {
        "video": ".webm",
        "start": "-start.png",
        "end": "-end.png",
    }
    field_by_type = {
        "video": "video",
        "start": "start_screenshot",
        "end": "end_screenshot",
    }
    suffix = suffix_by_type.get(artifact_type)
    if suffix is None or report["artifacts"].get(field_by_type[artifact_type]) is None:
        return None
    path = ARTIFACTS_DIR / "playtests" / f"playtest-{uuid.UUID(playtest_id).hex}{suffix}"
    return path if path.is_file() else None


def list_reports() -> list[dict]:
    directory = ARTIFACTS_DIR / "playtests"
    if not directory.is_dir():
        return []
    reports = []
    for report_path in sorted(
        directory.glob("playtest-*-report.json"),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    ):
        try:
            reports.append(json.loads(report_path.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            continue
    return reports
