// From scratch: the Game page's Edit tab. The teacher reviews every question
// (choices, correct answer, lesson passage) and can edit, delete or add them.

import { useEffect, useRef, useState } from "react";
import {
  allowedTypes,
  BLANK,
  blankDraft,
  changeType,
  fromDraft,
  MAX_CHOICES,
  problemsWith,
  toDraft,
  TYPE_LABELS,
  type QuestionDraft,
} from "../game/questionDraft";
import type { GameQuestion, QuestionType } from "../types/questions";
import Button from "./Button";
import "./QuestionEditor.css";

interface QuestionEditorProps {
  questions: GameQuestion[];
  genre: string;
  grade: string;
  onSave: (questions: GameQuestion[]) => void;
  onDirtyChange: (dirty: boolean) => void; // true while there are unsaved changes
}

function QuestionEditor({
  questions,
  genre,
  grade,
  onSave,
  onDirtyChange,
}: QuestionEditorProps) {
  const types = allowedTypes(genre, grade);
  const [drafts, setDrafts] = useState(() => questions.map(toDraft));
  const [dirty, setDirty] = useState(false);
  // Problems are only shown after the teacher tries to save.
  const [triedToSave, setTriedToSave] = useState(false);
  const [newType, setNewType] = useState<QuestionType>(types[0]);
  const cards = useRef(new Map<number, HTMLElement>());

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function update(next: QuestionDraft[]) {
    setDrafts(next);
    setDirty(true);
  }
  const edit = (key: number, change: (d: QuestionDraft) => QuestionDraft) =>
    update(drafts.map((d) => (d.key === key ? change(d) : d)));

  function addQuestion() {
    const draft = blankDraft(newType);
    update([...drafts, draft]);
    // Scroll to the new question once it's drawn.
    requestAnimationFrame(() => {
      const card = cards.current.get(draft.key);
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
      card?.querySelector("textarea")?.focus({ preventScroll: true });
    });
  }

  function deleteQuestion(key: number) {
    update(drafts.filter((d) => d.key !== key));
  }

  function discard() {
    if (!confirm("Throw away your changes and go back to the saved questions?"))
      return;
    setDrafts(questions.map(toDraft));
    setDirty(false);
    setTriedToSave(false);
  }

  const problems = new Map(drafts.map((d) => [d.key, problemsWith(d)]));
  const badCount = drafts.filter((d) => problems.get(d.key)!.length > 0).length;
  const noQuestions = drafts.length === 0;

  function save() {
    setTriedToSave(true);
    if (noQuestions) return;
    const firstBad = drafts.find((d) => problems.get(d.key)!.length > 0);
    if (firstBad) {
      const card = cards.current.get(firstBad.key);
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
      card?.focus({ preventScroll: true });
      return;
    }
    setDirty(false);
    setTriedToSave(false);
    onSave(drafts.map(fromDraft));
  }

  return (
    <section className="question-editor" aria-label="Edit questions">
      <p className="hint">
        Check every question before you share the game. Students only see the
        source passage after they answer.
      </p>

      {dirty && (
        <p className="editor-unsaved" role="status">
          You have unsaved changes. Click <strong>Save and play</strong> to keep
          them.
        </p>
      )}
      {triedToSave && (badCount > 0 || noQuestions) && (
        <p className="form-error" role="alert">
          {noQuestions
            ? "The game needs at least one question."
            : `${badCount} ${badCount === 1 ? "question needs" : "questions need"} fixing before you can save.`}
        </p>
      )}

      <ol className="editor-list">
        {drafts.map((d, index) => (
          <li
            key={d.key}
            className={`editor-card ${triedToSave && problems.get(d.key)!.length ? "has-problems" : ""}`}
            ref={(el) => {
              if (el) cards.current.set(d.key, el);
              else cards.current.delete(d.key);
            }}
            tabIndex={-1}
            aria-labelledby={`q-${d.key}-title`}
          >
            <div className="editor-card-head">
              <h2 id={`q-${d.key}-title`}>Question {index + 1}</h2>
              <label className="editor-type">
                <span className="visually-hidden">
                  Question {index + 1} type
                </span>
                <select
                  value={d.type}
                  onChange={(e) =>
                    edit(d.key, (q) =>
                      changeType(q, e.target.value as QuestionType),
                    )
                  }
                >
                  {/* Keep an AI-written type even if it's not normally offered. */}
                  {[...new Set([...types, d.type])].map((t) => (
                    <option key={t} value={t}>
                      {TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                className="editor-delete"
                onClick={() => deleteQuestion(d.key)}
                aria-label={`Delete question ${index + 1}`}
              >
                Delete
              </Button>
            </div>

            <label className="editor-field">
              Question
              <textarea
                rows={2}
                value={d.question}
                onChange={(e) =>
                  edit(d.key, (q) => ({ ...q, question: e.target.value }))
                }
                placeholder={
                  d.type === "fill_in_blank"
                    ? `e.g. Water vapor cools and turns into ${BLANK}.`
                    : "Type the question"
                }
              />
            </label>

            <AnswerFields draft={d} onChange={(c) => edit(d.key, c)} />

            <label className="editor-field">
              Source passage from the lesson
              <textarea
                rows={2}
                value={d.source}
                onChange={(e) =>
                  edit(d.key, (q) => ({ ...q, source: e.target.value }))
                }
                placeholder="The lesson sentence that shows the answer (optional)"
              />
            </label>

            {triedToSave && problems.get(d.key)!.length > 0 && (
              <ul className="editor-problems">
                {problems.get(d.key)!.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <div className="editor-add">
        <label>
          <span className="visually-hidden">New question type</span>
          <select
            value={newType}
            onChange={(e) => setNewType(e.target.value as QuestionType)}
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <Button onClick={addQuestion}>+ Add question</Button>
      </div>

      <div className="editor-actions">
        <Button onClick={save} disabled={!dirty}>
          Save and play
        </Button>
        <Button
          className="editor-secondary"
          onClick={discard}
          disabled={!dirty}
        >
          Discard changes
        </Button>
      </div>
    </section>
  );
}

// The correct answer (and choices), which look different for each type.
function AnswerFields({
  draft: d,
  onChange,
}: {
  draft: QuestionDraft;
  onChange: (change: (d: QuestionDraft) => QuestionDraft) => void;
}) {
  if (d.type === "multiple_choice") {
    const setChoice = (i: number, text: string) =>
      onChange((q) => ({
        ...q,
        choices: q.choices.map((c, j) => (j === i ? text : c)),
      }));
    const removeChoice = (i: number) =>
      onChange((q) => ({
        ...q,
        choices: q.choices.filter((_, j) => j !== i),
        // Keep the same choice marked correct after the list shifts.
        correctChoice:
          q.correctChoice === i
            ? 0
            : q.correctChoice > i
              ? q.correctChoice - 1
              : q.correctChoice,
      }));
    return (
      <fieldset className="editor-answers">
        <legend>Choices (select the correct one)</legend>
        {d.choices.map((choice, i) => (
          <div key={i} className="editor-choice">
            <input
              type="radio"
              name={`correct-${d.key}`}
              checked={d.correctChoice === i}
              onChange={() => onChange((q) => ({ ...q, correctChoice: i }))}
              aria-label={`Choice ${i + 1} is correct`}
            />
            <input
              type="text"
              value={choice}
              onChange={(e) => setChoice(i, e.target.value)}
              aria-label={`Choice ${i + 1}`}
              className={d.correctChoice === i ? "is-correct" : ""}
            />
            {d.correctChoice === i && (
              <span className="editor-correct-tag">Correct</span>
            )}
            <Button
              className="editor-remove"
              onClick={() => removeChoice(i)}
              aria-label={`Delete choice ${i + 1}`}
            >
              ✕
            </Button>
          </div>
        ))}
        {d.choices.length < MAX_CHOICES && (
          <Button
            className="editor-secondary"
            onClick={() =>
              onChange((q) => ({ ...q, choices: [...q.choices, ""] }))
            }
          >
            + Add choice
          </Button>
        )}
      </fieldset>
    );
  }

  if (d.type === "true_false") {
    return (
      <fieldset className="editor-answers">
        <legend>Correct answer</legend>
        {(["True", "False"] as const).map((value) => (
          <label key={value} className="editor-tf">
            <input
              type="radio"
              name={`tf-${d.key}`}
              checked={d.trueFalseAnswer === value}
              onChange={() =>
                onChange((q) => ({ ...q, trueFalseAnswer: value }))
              }
            />
            {value}
          </label>
        ))}
      </fieldset>
    );
  }

  // Typed answers: the answer, plus other spellings that also count.
  return (
    <fieldset className="editor-answers">
      <legend>Correct answer (what the student types)</legend>
      <input
        type="text"
        value={d.answer}
        onChange={(e) => onChange((q) => ({ ...q, answer: e.target.value }))}
        aria-label="Correct answer"
        className="is-correct"
      />
      <p className="editor-small">
        Also accept (other spellings or ways to say it):
      </p>
      {d.acceptedAnswers.map((a, i) => (
        <div key={i} className="editor-choice">
          <input
            type="text"
            value={a}
            onChange={(e) =>
              onChange((q) => ({
                ...q,
                acceptedAnswers: q.acceptedAnswers.map((x, j) =>
                  j === i ? e.target.value : x,
                ),
              }))
            }
            aria-label={`Also accept ${i + 1}`}
          />
          <Button
            className="editor-remove"
            onClick={() =>
              onChange((q) => ({
                ...q,
                acceptedAnswers: q.acceptedAnswers.filter((_, j) => j !== i),
              }))
            }
            aria-label={`Delete accepted answer ${i + 1}`}
          >
            ✕
          </Button>
        </div>
      ))}
      <Button
        className="editor-secondary"
        onClick={() =>
          onChange((q) => ({
            ...q,
            acceptedAnswers: [...q.acceptedAnswers, ""],
          }))
        }
      >
        + Add another accepted answer
      </Button>
      <p className="editor-small">
        Capitals, spaces, “the/a/an”, number words (7 = seven) and small typos
        are already allowed.
      </p>
    </fieldset>
  );
}

export default QuestionEditor;
