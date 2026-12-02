// From scratch: lenient checking for typed answers.

import type { GameQuestion } from "../../types/questions";

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  thirteen: "13",
  fourteen: "14",
  fifteen: "15",
  sixteen: "16",
  seventeen: "17",
  eighteen: "18",
  nineteen: "19",
  twenty: "20",
  thirty: "30",
  forty: "40",
  fifty: "50",
  sixty: "60",
  seventy: "70",
  eighty: "80",
  ninety: "90",
  hundred: "100",
};

// "The  Sun!" -> "sun", "Seven" -> "7", "1,000" -> "1000", "café" -> "cafe".
export function normalizeAnswer(text: string): string {
  const words = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .toLowerCase()
    .replace(/(\d),(\d)/g, "$1$2") // 1,000 -> 1000
    .replace(/[^a-z0-9.\s]/g, " ") // punctuation
    .replace(/\.(?!\d)/g, " ") // full stops, but keep decimals like 2.5
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => NUMBER_WORDS[word] ?? word);
  // "the sun" and "a volcano" count the same as "sun" and "volcano".
  if (words.length > 1 && ["the", "a", "an"].includes(words[0])) words.shift();
  return words.join(" ");
}

// Number of single-letter changes (add, remove, swap one letter) between two words.
function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return row[b.length];
}

// True if a typed answer matches the answer or one of the accepted answers.
// One wrong letter is forgiven in words of 5+ letters (not in numbers).
export function isTypedAnswerCorrect(typed: string, q: GameQuestion): boolean {
  const guess = normalizeAnswer(typed);
  if (!guess) return false;
  return [q.answer, ...(q.accepted_answers ?? [])].some((option) => {
    const expected = normalizeAnswer(option);
    if (guess === expected) return true;
    const isWord = /[a-z]/.test(expected);
    return isWord && expected.length >= 5 && editDistance(guess, expected) <= 1;
  });
}
