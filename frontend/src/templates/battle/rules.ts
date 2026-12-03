// From scratch: Monster Battle's waves, monsters, difficulty and timer settings.
// Change numbers here to tune the game; nothing else needs to change.

import type { GameQuestion, QuestionType } from "../../types/questions";

export type MonsterKind =
  "slime" | "fireSlime" | "bigSlime" | "skeleton" | "skeletonKing";
export type Difficulty = "Easy" | "Medium" | "Hard";

export interface MonsterStats {
  name: string; // shown on the question panel ("Slime strikes!")
  // Its name with the free art pack, where it looks different (no skeleton).
  freeArtName?: string;
  hp: number; // correct answers needed to defeat it
  speed: number; // arena pixels per second
  damage: number; // HP the hero loses on a wrong answer
}

export const MONSTERS: Record<MonsterKind, MonsterStats> = {
  slime: { name: "Slime", hp: 1, speed: 18, damage: 1 },
  fireSlime: { name: "Fire slime", hp: 1, speed: 32, damage: 1 },
  bigSlime: { name: "Big slime", hp: 1, speed: 22, damage: 2 },
  skeleton: {
    name: "Skeleton",
    freeArtName: "Grey slime",
    hp: 1,
    speed: 20,
    damage: 1,
  },
  skeletonKing: {
    name: "Skeleton King",
    freeArtName: "Slime King",
    hp: 3,
    speed: 14,
    damage: 3,
  },
};

// Five waves; the boss comes last. Beat wave 5 to win.
export const WAVES: MonsterKind[][] = [
  ["slime", "slime", "slime"],
  ["slime", "slime", "skeleton", "slime", "skeleton"],
  ["slime", "skeleton", "slime", "bigSlime", "bigSlime"],
  ["fireSlime", "skeleton", "fireSlime", "bigSlime", "bigSlime"],
  ["skeletonKing", "skeleton", "skeleton"], // the king and his guards
];

// ---- How monsters move ----
// Each monster gets one of these when it appears, picked at random using the
// weights below (bigger number = more likely), so they don't all march
// straight at the hero.
//   chase:  straight for the hero (round fences and trees).
//   flank:  swings out wide to come at the hero from the side, then closes in.
//   circle: prowls round the hero at a distance for a while, then closes in.
//   wander: ambles about until the hero comes near (or it gets bored), then
//           charges.
export type MonsterBehavior = "chase" | "flank" | "circle" | "wander";

export const BEHAVIOR_MIX: Record<
  MonsterKind,
  Partial<Record<MonsterBehavior, number>>
> = {
  slime: { chase: 3, flank: 2, circle: 2, wander: 3 },
  fireSlime: { chase: 2, flank: 3 }, // fast and aggressive
  bigSlime: { chase: 2, circle: 2, wander: 1 },
  skeleton: { chase: 2, flank: 3, circle: 2 }, // sneaky: likes coming from the side
  skeletonKing: { chase: 1 },
};

export const FLANK_DISTANCE = 56; // how far to the side flankers swing out
export const CIRCLE_DISTANCE = 64; // how far from the hero circlers prowl
export const CIRCLE_MS = { min: 3000, max: 6000 }; // how long they prowl
export const WANDER_MS = { min: 4000, max: 8000 }; // how long before charging
export const WANDER_NOTICE_DISTANCE = 70; // wanderers charge if the hero is this close
export const WANDER_SPEED = 0.6; // wanderers amble at this share of their speed

// Every monster freezes while a question is open, whatever the difficulty, so
// slow readers aren't punished. Difficulty changes speed, damage and the timer.
export const DIFFICULTY: Record<
  Difficulty,
  {
    speedMultiplier: number;
    extraDamage: number;
    timerMultiplier: number;
    windupMs: number; // warning flash before a monster strikes
  }
> = {
  Easy: {
    speedMultiplier: 0.8,
    extraDamage: 0,
    timerMultiplier: 1.5,
    windupMs: 900,
  },
  Medium: {
    speedMultiplier: 1,
    extraDamage: 0,
    timerMultiplier: 1,
    windupMs: 700,
  },
  Hard: {
    speedMultiplier: 1.25,
    extraDamage: 1,
    timerMultiplier: 0.8,
    windupMs: 550,
  },
};

// ---- Dodging and attacking ----
// A monster that reaches the hero flashes (windupMs above), then strikes. If
// the hero has walked out of reach it misses; otherwise the student answers a
// question to dodge, and a wrong answer costs HP.
// To attack, the student faces a nearby monster and presses Space (or the
// Attack button, or taps the monster). A right answer hits it; a wrong one
// just misses, with a longer wait before the next attack.

export type FightMode = "dodge" | "attack";

// How far a strike reaches, in arena pixels (the hero is about 16 wide).
export const STRIKE_RANGE = 24;
// How close a monster has to be for the hero to attack it.
export const ATTACK_RANGE = 34;
// A monster waits this long after striking or being hit before winding up again.
export const MONSTER_COOLDOWN_MS = 2000;
// Breathing room after any question: no monster starts a wind-up for this long,
// and one caught mid-wind-up gets at least half its warning again.
export const AFTER_QUESTION_GRACE_MS = 700;
// The hero's wait before attacking again.
export const HERO_COOLDOWN_MS = {
  hit: 1000, // after a right answer
  miss: 2500, // after a wrong answer
  whiff: 400, // after swinging with no monster in front
};

// ---- Question timer ----
// Running out of time counts as a wrong answer.

// Starting seconds for each type of question: quicker to answer true/false
// than to pick from several choices or type an answer.
export const TIMER_BASE_SECONDS: Record<QuestionType, number> = {
  true_false: 8,
  multiple_choice: 12,
  type_answer: 20,
  fill_in_blank: 20,
};
// Extra reading time for each word of the question and its choices.
export const TIMER_SECONDS_PER_WORD = 0.4;
// Younger students read more slowly. Grades not listed get 1.
export const TIMER_GRADE_MULTIPLIER: Record<string, number> = {
  K: 1.5,
  "1": 1.5,
  "2": 1.5,
  "3": 1.2,
  "4": 1.2,
};
// Each wave gets this much less time than the one before (0.1 = 10%)...
export const TIMER_WAVE_SHRINK = 0.1;
// ...but never less than this share of the wave 1 time.
export const TIMER_MIN_WAVE_MULTIPLIER = 0.6;
// The timer bar turns red for the last few seconds.
export const TIMER_WARNING_SECONDS = 3;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

// Seconds to answer a question, rounded to a whole second.
export function questionSeconds(
  question: GameQuestion,
  wave: number, // 0 = the first wave
  grade: string,
  difficulty: Difficulty,
): number {
  const words =
    wordCount(question.question) +
    (question.choices ?? []).reduce((n, c) => n + wordCount(c), 0);
  const reading =
    (TIMER_BASE_SECONDS[question.type] ?? TIMER_BASE_SECONDS.multiple_choice) +
    words * TIMER_SECONDS_PER_WORD;
  const waveMultiplier = Math.max(
    TIMER_MIN_WAVE_MULTIPLIER,
    1 - TIMER_WAVE_SHRINK * wave,
  );
  return Math.round(
    reading *
      (TIMER_GRADE_MULTIPLIER[grade] ?? 1) *
      DIFFICULTY[difficulty].timerMultiplier *
      waveMultiplier,
  );
}

// ---- Dashing ----
// A quick burst in the way the hero is moving (or facing). Strikes can't land
// during it, so it's an escape from a monster that's winding up.
export const DASH_CHARGES = 2;
export const DASH_RECHARGE_MS = 4000; // one charge comes back this often
export const DASH_DISTANCE = 44; // arena pixels (the arena is 384 wide)
export const DASH_MS = 160;
export const DASH_SAFE_MS = 300; // strikes miss for this long after a dash starts

export const MAX_HP = 10;

// Streak rewards. A streak drops a chest in the arena; walking to it opens it.
// treasure: +HP or a shield (a surprise). freeze: freezes the monsters.
export type ChestReward = "treasure" | "freeze";
export const HEAL_EVERY = 3; // correct answers in a row (a treasure chest)
export const HEAL_AMOUNT = 2;
// Chance a treasure chest holds a shield instead of HP. It's always HP if the
// hero already has a shield, and always a shield if their HP is full.
export const SHIELD_CHANCE = 0.45;

// ---- Shield and parry ----
// A shield turns on by itself and blocks the next strike: no question, no
// damage, and the shield breaks. Pressing Attack in the last part of a
// monster's wind-up (its "!" turns gold) parries instead: the shield stays and
// the student gets a free attack question.
export const PARRY_WINDOW_MS = 450;
export const FREEZE_EVERY = 5;
export const FREEZE_MS = 5000;
// A chest disappears if it isn't opened in this long. The clock stops while a
// question is open, so reading slowly doesn't cost the chest.
export const CHEST_MS = 12000;
// Answering an attack question this fast is a critical hit: it also hits the
// nearest other monster.
export const CRITICAL_MS = 5000;
