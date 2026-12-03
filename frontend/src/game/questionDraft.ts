// From scratch: the question editor's data — turning questions into editable
// drafts, checking them, and turning them back. No React here, so it's easy to test.
// The rules match the backend's is_good_question (backend/pipeline/orchestrator.py).

import type { GameQuestion, QuestionType } from "../types/questions";

// One question while the teacher edits it. Multiple choice remembers WHICH
// choice is correct (an index), so retyping that choice keeps it correct.
export interface QuestionDraft {
  key: number; // stable id for React lists; not saved
  type: QuestionType;
  question: string;
  choices: string[]; // multiple_choice only
  correctChoice: number; // multiple_choice: index into choices
  trueFalseAnswer: "True" | "False";
  answer: string; // typed types: what the student types
  acceptedAnswers: string[]; // typed types: other answers that also count
  source: string; // the lesson passage that backs up the answer
}

export const TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: "Multiple choice",
  true_false: "True or false",
  type_answer: "Type the answer",
  fill_in_blank: "Fill in the blank",
};

export const MIN_CHOICES = 2;
export const MAX_CHOICES = 6;
export const MAX_TYPED_WORDS = 3; // students have to type it
export const BLANK = "___";
// Grades that can't type well yet get no typed questions (same as the backend).
const NO_TYPING_GRADES = ["K", "1"];

// Which question types a game can use.
export function allowedTypes(genre: string, grade: string): QuestionType[] {
  if (genre !== "Monster Battle") return ["multiple_choice", "true_false"];
  if (NO_TYPING_GRADES.includes(grade))
    return ["multiple_choice", "true_false"];
  return ["multiple_choice", "true_false", "type_answer", "fill_in_blank"];
}

let nextKey = 1;

export function toDraft(q: GameQuestion): QuestionDraft {
  const choices = q.type === "multiple_choice" ? [...(q.choices ?? [])] : [];
  return {
    key: nextKey++,
    type: q.type,
    question: q.question,
    choices,
    correctChoice: Math.max(0, choices.indexOf(q.answer)),
    trueFalseAnswer: q.answer === "False" ? "False" : "True",
    answer:
      q.type === "type_answer" || q.type === "fill_in_blank" ? q.answer : "",
    acceptedAnswers: [...(q.accepted_answers ?? [])],
    source: q.source ?? "",
  };
}

export function blankDraft(type: QuestionType): QuestionDraft {
  return {
    key: nextKey++,
    type,
    question: "",
    choices: ["", ""],
    correctChoice: 0,
    trueFalseAnswer: "True",
    answer: "",
    acceptedAnswers: [],
    source: "",
  };
}

// Switching type keeps what still makes sense (the text, the source, and the
// correct answer where it can).
export function changeType(
  d: QuestionDraft,
  type: QuestionType,
): QuestionDraft {
  const currentAnswer =
    d.type === "multiple_choice"
      ? (d.choices[d.correctChoice] ?? "")
      : d.type === "true_false"
        ? d.trueFalseAnswer
        : d.answer;
  const next = { ...d, type };
  if (type === "multiple_choice" && d.choices.length < MIN_CHOICES) {
    next.choices = [currentAnswer, ""];
    next.correctChoice = 0;
  }
  if (type === "type_answer" || type === "fill_in_blank") {
    next.answer = d.answer || currentAnswer;
  }
  return next;
}

const clean = (s: string) => s.trim();

// What's wrong with a question, in words a teacher understands. Empty = OK.
export function problemsWith(d: QuestionDraft): string[] {
  const problems: string[] = [];
  if (!clean(d.question)) problems.push("Write the question.");

  if (d.type === "multiple_choice") {
    const choices = d.choices.map(clean);
    if (choices.some((c) => !c)) {
      problems.push("Fill in every choice, or delete the empty ones.");
    }
    if (choices.length < MIN_CHOICES) {
      problems.push(`Give at least ${MIN_CHOICES} choices.`);
    }
    const filled = choices.filter(Boolean).map((c) => c.toLowerCase());
    if (new Set(filled).size < filled.length) {
      problems.push("Two choices are the same. Make each choice different.");
    }
    if (!choices[d.correctChoice]) {
      problems.push("Pick the correct answer.");
    }
  } else if (d.type === "type_answer" || d.type === "fill_in_blank") {
    const answer = clean(d.answer);
    if (!answer) {
      problems.push("Write the correct answer.");
    } else if (answer.split(/\s+/).length > MAX_TYPED_WORDS) {
      problems.push(
        `Keep the answer to ${MAX_TYPED_WORDS} words or fewer, so students can type it.`,
      );
    }
    if (d.type === "fill_in_blank" && !d.question.includes(BLANK)) {
      problems.push(`Put ${BLANK} in the question where the answer goes.`);
    }
  }
  // The backend and the automatic playtest reject questions without one, and
  // students see it after answering.
  if (!clean(d.source)) {
    problems.push("Add the sentence from the lesson that shows the answer.");
  }
  return problems;
}

// Back to the shape the games play. Call only when problemsWith is empty.
export function fromDraft(d: QuestionDraft): GameQuestion {
  const base = {
    type: d.type,
    question: clean(d.question),
    source: clean(d.source),
  };
  if (d.type === "multiple_choice") {
    const choices = d.choices.map(clean);
    return { ...base, choices, answer: choices[d.correctChoice] };
  }
  if (d.type === "true_false") {
    return { ...base, choices: ["True", "False"], answer: d.trueFalseAnswer };
  }
  const answer = clean(d.answer);
  const accepted = [
    ...new Set(d.acceptedAnswers.map(clean).filter((a) => a && a !== answer)),
  ];
  return accepted.length > 0
    ? { ...base, answer, accepted_answers: accepted }
    : { ...base, answer };
}
