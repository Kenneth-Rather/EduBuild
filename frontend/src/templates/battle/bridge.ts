// From scratch: how the React game screen and the Phaser arena talk.
// React owns the rules (HP, questions, streaks); the arena only draws, moves
// things, and reports when a monster reaches the hero.

import type { ChestReward, MonsterKind } from "./rules";

export interface MonsterSpec {
  id: number;
  kind: MonsterKind;
  hp: number;
  speed: number;
}

// React -> arena
export type ArenaCommand =
  | { type: "spawnWave"; monsters: MonsterSpec[] }
  // The answer to the question for the monster that's fighting the hero.
  | { type: "resolve"; correct: boolean; critical: boolean }
  // The student closed the feedback: the fight is over, monsters move again.
  | { type: "release" }
  | { type: "freeze"; ms: number }
  // A streak reward: put a chest somewhere for the hero to walk to.
  | { type: "dropChest"; id: number; reward: ChestReward }
  | { type: "heal" }
  | { type: "gameOver"; won: boolean };

// Arena -> React
export type ArenaEvent =
  | { type: "ready"; artLoaded: boolean }
  | { type: "engage"; monsterId: number; kind: MonsterKind }
  | { type: "waveCleared" }
  | { type: "chestOpened"; id: number; reward: ChestReward };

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
