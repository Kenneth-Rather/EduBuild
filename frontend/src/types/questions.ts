// From scratch: matches the backend writer's JSON output (pipeline/prompts.py).

// Question types the AI can write. Trivia only uses multiple_choice.
export type QuestionType =
  | "multiple_choice"
  | "true_false"
  | "type_answer" // the student types a short answer
  | "fill_in_blank"; // a lesson sentence with "___"; the student types the word

export interface GameQuestion {
  type: QuestionType;
  question: string;
  choices?: string[]; // multiple_choice and true_false only
  answer: string; // the correct choice's text, or the expected typed answer
  accepted_answers?: string[]; // other correct typed answers, e.g. "7" for "seven"
  source: string; // lesson sentence that backs up the answer
}

// What a finished generation gives back, whatever the genre.
export interface GeneratedGame {
  questions: GameQuestion[];
}

export const isTypedQuestion = (q: GameQuestion) =>
  q.type === "type_answer" || q.type === "fill_in_blank";
