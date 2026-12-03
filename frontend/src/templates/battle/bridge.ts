// From scratch: how the React game screen and the Phaser arena talk.
// React owns the rules (HP, questions, streaks); the arena only draws, moves
// things, and reports when a monster reaches the hero.

import type { ChestReward, FightMode, MonsterKind } from "./rules";

export interface MonsterSpec {
  id: number;
  kind: MonsterKind;
  hp: number;
  speed: number;
}

// React -> arena
export type ArenaCommand =
  | { type: "spawnWave"; monsters: MonsterSpec[] }
  // The student pressed Attack (Space, the button, or tapping a monster).
  | { type: "attack" }
  // The student pressed Dash (Shift or the button).
  | { type: "dash" }
  // The answer to the open question.
  | { type: "resolve"; correct: boolean; critical: boolean }
  // The student closed the feedback: the fight is over, monsters move again.
  | { type: "release" }
  | { type: "freeze"; ms: number }
  // A streak reward: put a chest somewhere for the hero to walk to.
  | { type: "dropChest"; id: number; reward: ChestReward }
  | { type: "heal" }
  // The hero picked up a shield.
  | { type: "shield" }
  | { type: "gameOver"; won: boolean };

// Arena -> React
export type ArenaEvent =
  | { type: "ready"; artLoaded: boolean; premiumArt: boolean }
  // A question opens: a monster strikes (dodge) or the hero attacks one.
  | { type: "engage"; monsterId: number; kind: MonsterKind; mode: FightMode }
  // Attack pressed with no monster in front of the hero, in reach.
  | { type: "noTarget" }
  // The hero can't attack again for this long (starts after the question closes).
  | { type: "heroCooldown"; ms: number }
  // How many dashes are ready (sent whenever it changes).
  | { type: "dashes"; charges: number }
  | { type: "waveCleared" }
  | { type: "chestOpened"; id: number; reward: ChestReward }
  // The shield blocked a strike and broke.
  | { type: "shieldBroken" }
  // A parry: the shield stays, and an attack question follows ("engage").
  | { type: "parried" };

type Listener<T> = (message: T) => void;

export class ArenaBridge {
  private toArena: Listener<ArenaCommand>[] = [];
  private toReact: Listener<ArenaEvent>[] = [];

  send(command: ArenaCommand) {
    this.toArena.forEach((listener) => listener(command));
  }
  emit(event: ArenaEvent) {
    this.toReact.forEach((listener) => listener(event));
  }
  onCommand(listener: Listener<ArenaCommand>) {
    this.toArena.push(listener);
    return () => {
      this.toArena = this.toArena.filter((l) => l !== listener);
    };
  }
  onEvent(listener: Listener<ArenaEvent>) {
    this.toReact.push(listener);
    return () => {
      this.toReact = this.toReact.filter((l) => l !== listener);
    };
  }
}
