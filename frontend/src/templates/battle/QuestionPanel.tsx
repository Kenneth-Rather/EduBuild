// From scratch: the question that pops up when a monster reaches the hero.

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { isTypedQuestion, type GameQuestion } from "../../types/questions";
import { isTypedAnswerCorrect } from "./answerCheck";
import { TIMER_WARNING_SECONDS, type FightMode } from "./rules";

export interface AnswerResult {
  correct: boolean;
  critical: boolean;
  timedOut: boolean;
}

interface QuestionPanelProps {
  question: GameQuestion;
  monsterName: string;
  mode: FightMode; // dodging a strike, or attacking
  result?: AnswerResult; // set once the student has answered
  seconds: number; // time limit; running out counts as wrong
  continueLabel: string; // button after a wrong answer
  onAnswer: (correct: boolean, timedOut?: boolean) => void;
  onContinue: () => void;
}

// A right answer closes the panel by itself after this long.
const AUTO_CONTINUE_MS = 900;

// Space attacks in the arena, so a student still pressing it when a question
// pops up mustn't pick an answer by accident. Enter, 1-4 and clicks still work.
const ignoreSpace = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
  if (event.key === " ") event.preventDefault();
};

function shuffle<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function QuestionPanel({
  question,
  monsterName,
  mode,
  result,
  seconds,
  continueLabel,
  onAnswer,
  onContinue,
}: QuestionPanelProps) {
  const [typed, setTyped] = useState("");
  const [msLeft, setMsLeft] = useState(seconds * 1000);
  const typedQuestion = isTypedQuestion(question);
  // Shuffle multiple-choice answers once per question; True/False stays in order.
  const choices = useMemo(
    () =>
      question.type === "multiple_choice"
        ? shuffle(question.choices ?? [])
        : (question.choices ?? []),
    [question],
  );

  // Number keys 1-4 pick a choice (handy on a projector keyboard).
  useEffect(() => {
    if (result || typedQuestion) return;
    function onKey(event: KeyboardEvent) {
      const index = Number(event.key) - 1;
      if (index >= 0 && index < choices.length) {
        onAnswer(choices[index] === question.answer);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, typedQuestion, choices, question, onAnswer]);

  // Count down until the student answers. The panel is new for each question.
  useEffect(() => {
    if (result) return;
    const endsAt = performance.now() + msLeft;
    const timer = setInterval(() => {
      const left = Math.max(0, endsAt - performance.now());
      setMsLeft(left);
      if (left === 0) onAnswer(false, true);
    }, 100);
    return () => clearInterval(timer);
    // msLeft is only the starting point; re-running on every tick would reset it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, onAnswer]);

  useEffect(() => {
    if (!result?.correct) return;
    const timer = setTimeout(onContinue, AUTO_CONTINUE_MS);
    return () => clearTimeout(timer);
  }, [result, onContinue]);

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    if (typed.trim()) onAnswer(isTypedAnswerCorrect(typed, question));
  }

  return (
    <section className="battle-question" aria-labelledby="battle-question-text">
      <p className={`battle-question-monster is-${mode}`}>
        {mode === "dodge"
          ? `${monsterName} strikes! Answer to dodge.`
          : `You attack the ${monsterName.toLowerCase()}! Answer to hit it.`}
      </p>
      {!result && (
        <div className="battle-timer">
          <div
            className={`battle-timer-bar ${msLeft <= TIMER_WARNING_SECONDS * 1000 ? "is-low" : ""}`}
            role="progressbar"
            aria-label="Time left"
            aria-valuemin={0}
            aria-valuemax={seconds}
            aria-valuenow={Math.ceil(msLeft / 1000)}
            aria-valuetext={`${Math.ceil(msLeft / 1000)} seconds left`}
          >
            <div
              className="battle-timer-fill"
              style={{ width: `${(msLeft / (seconds * 1000)) * 100}%` }}
            />
          </div>
          <span className="battle-timer-number" aria-hidden="true">
            ⏱ {Math.ceil(msLeft / 1000)}
          </span>
        </div>
      )}
      <h2 id="battle-question-text" className="battle-question-text">
        {question.question}
      </h2>

      {!result && !typedQuestion && (
        <div className="battle-choices">
          {choices.map((choice, index) => (
            <button
              key={choice}
              type="button"
              className="battle-choice"
              autoFocus={index === 0}
              onKeyDown={ignoreSpace}
              onKeyUp={ignoreSpace}
              onClick={() => onAnswer(choice === question.answer)}
            >
              <span className="battle-choice-key" aria-hidden="true">
                {index + 1}
              </span>
              {choice}
            </button>
          ))}
        </div>
      )}

      {!result && typedQuestion && (
        <form className="battle-typed" onSubmit={submitTyped}>
          <label className="visually-hidden" htmlFor="battle-typed-answer">
            Your answer
          </label>
          <input
            id="battle-typed-answer"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="Type your answer"
          />
          <button type="submit" disabled={!typed.trim()}>
            Attack!
          </button>
        </form>
      )}

      {result && (
        <div
          className={`battle-feedback ${result.correct ? "is-correct" : "is-wrong"}`}
          role="status"
        >
          {result.correct ? (
            <p className="battle-feedback-title">
              {mode === "dodge"
                ? "✓ Dodged!"
                : `✓ Hit!${result.critical ? " Critical hit — so fast!" : ""}`}
            </p>
          ) : (
            <>
              <p className="battle-feedback-title">
                {result.timedOut
                  ? "⏰ Time's up!"
                  : mode === "dodge"
                    ? "✗ Ouch!"
                    : "✗ Missed!"}{" "}
                The answer was{" "}
                <strong>{question.answer}</strong>.
              </p>
              {question.source && (
                <p className="battle-feedback-source">
                  From the lesson: “{question.source}”
                </p>
              )}
              <button
                type="button"
                autoFocus
                onKeyDown={ignoreSpace}
                onKeyUp={ignoreSpace}
                onClick={onContinue}
              >
                {continueLabel}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export default QuestionPanel;
