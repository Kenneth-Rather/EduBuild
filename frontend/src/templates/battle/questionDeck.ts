// From scratch: hands out questions; missed ones come back a few turns later.

import type { GameQuestion } from "../../types/questions";

// A missed question comes back after this many other questions.
const RETRY_AFTER = 3;

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class QuestionDeck {
  private readonly all: GameQuestion[];
  private queue: GameQuestion[];

  constructor(questions: GameQuestion[]) {
    this.all = questions;
    this.queue = shuffle(questions);
  }

  // The next question. Starts over (reshuffled) if every question has been used.
  next(): GameQuestion {
    if (this.queue.length === 0) this.queue = shuffle(this.all);
    return this.queue.shift()!;
  }

  // Put a missed question back in, a few questions from now.
  retryLater(question: GameQuestion) {
    this.queue.splice(Math.min(RETRY_AFTER, this.queue.length), 0, question);
  }
}
