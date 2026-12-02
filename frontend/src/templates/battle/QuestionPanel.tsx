// From scratch: the question that pops up when a monster reaches the hero.

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { isTypedQuestion, type GameQuestion } from "../../types/questions";
import { isTypedAnswerCorrect } from "./answerCheck";

export interface AnswerResult {
  correct: boolean;
  critical: boolean;
}

interface QuestionPanelProps {
  question: GameQuestion;
  monsterName: string;
  result?: AnswerResult; // set once the student has answered
  continueLabel: string; // button after a wrong answer
  onAnswer: (correct: boolean) => void;
  onContinue: () => void;
}

// A right answer closes the panel by itself after this long.
const AUTO_CONTINUE_MS = 900;

function shuffle<T>(items: T[]): T[] {
  return [...items].sort(() => Math.random() - 0.5);
}

function QuestionPanel({
  question,
  monsterName,
  result,
  continueLabel,
  onAnswer,
  onContinue,
}: QuestionPanelProps) {
  const [typed, setTyped] = useState("");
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
      <p className="battle-question-monster">
        {monsterName} attacks! Answer to strike back.
      </p>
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
              ✓ Hit!{result.critical && " Critical hit — so fast!"}
            </p>
          ) : (
            <>
              <p className="battle-feedback-title">
                ✗ Ouch! The answer was <strong>{question.answer}</strong>.
              </p>
              {question.source && (
                <p className="battle-feedback-source">
                  From the lesson: “{question.source}”
                </p>
              )}
              <button type="button" autoFocus onClick={onContinue}>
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
