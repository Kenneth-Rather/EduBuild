// From scratch: Monster Battle's waves, monsters and difficulty settings.
// Change numbers here to tune the game; nothing else needs to change.

export type MonsterKind = "slime" | "fireSlime" | "bigSlime" | "slimeKing";
export type Difficulty = "Easy" | "Medium" | "Hard";

// What happens to the other monsters while a question is open.
// pause: everything stops. slow: they creep in. run: they keep coming.
export type Pace = "pause" | "slow" | "run";

export interface MonsterStats {
  name: string; // shown on the question panel ("A slime attacks!")
  hp: number; // correct answers needed to defeat it
  speed: number; // arena pixels per second
  damage: number; // HP the hero loses on a wrong answer
}

export const MONSTERS: Record<MonsterKind, MonsterStats> = {
  slime: { name: "Slime", hp: 1, speed: 18, damage: 1 },
  fireSlime: { name: "Fire slime", hp: 1, speed: 32, damage: 1 },
  bigSlime: { name: "Big slime", hp: 1, speed: 22, damage: 2 },
  slimeKing: { name: "Slime King", hp: 3, speed: 14, damage: 3 },
};

// Five waves; the boss comes last. Beat wave 5 to win.
export const WAVES: MonsterKind[][] = [
  ["slime", "slime", "slime"],
  ["slime", "slime", "slime", "slime", "slime"],
  ["slime", "slime", "slime", "bigSlime", "bigSlime"],
  ["fireSlime", "fireSlime", "bigSlime", "bigSlime"],
  ["slimeKing", "slime", "slime"],
];

export const DIFFICULTY: Record<
  Difficulty,
  { pace: Pace; speedMultiplier: number; extraDamage: number }
> = {
  Easy: { pace: "pause", speedMultiplier: 0.8, extraDamage: 0 },
  Medium: { pace: "slow", speedMultiplier: 1, extraDamage: 0 },
  Hard: { pace: "run", speedMultiplier: 1.25, extraDamage: 1 },
};

// While a question is open, other monsters move at this fraction of their speed.
export const PACE_SPEED: Record<Pace, number> = {
  pause: 0,
  slow: 0.25,
  run: 1,
};

export const MAX_HP = 10;

// Streak rewards. A streak drops a chest in the arena; walking to it opens it.
export type ChestReward = "heal" | "freeze";
export const HEAL_EVERY = 3; // correct answers in a row
export const HEAL_AMOUNT = 2;
export const FREEZE_EVERY = 5;
export const FREEZE_MS = 5000;
// A chest disappears if it isn't opened in this long. The clock stops while a
// question is open, so reading slowly doesn't cost the chest.
export const CHEST_MS = 12000;
// Answering this fast is a critical hit: it also hits the nearest other monster.
export const CRITICAL_MS = 5000;
