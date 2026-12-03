// Integrates Phaser (open source game engine); scene logic from scratch.
// Draws the forest clearing, moves the hero and monsters, and tells React
// when a monster reaches the hero. React decides everything else.

import Phaser from "phaser";
import type { ArenaBridge, ArenaCommand, MonsterSpec } from "../bridge";
import {
  AFTER_QUESTION_GRACE_MS,
  ATTACK_RANGE,
  BEHAVIOR_MIX,
  CIRCLE_DISTANCE,
  CIRCLE_MS,
  FLANK_DISTANCE,
  WANDER_MS,
  WANDER_NOTICE_DISTANCE,
  WANDER_SPEED,
  type MonsterBehavior,
  CHEST_MS,
  DASH_CHARGES,
  DASH_DISTANCE,
  DASH_MS,
  DASH_RECHARGE_MS,
  DASH_SAFE_MS,
  HERO_COOLDOWN_MS,
  MONSTER_COOLDOWN_MS,
  PARRY_WINDOW_MS,
  STRIKE_RANGE,
  type ChestReward,
  type FightMode,
  type MonsterKind,
} from "../rules";
import {
  fenceTiles,
  THEME,
  type MonsterLook,
  type SceneryObject,
  type SpriteSheet,
} from "../themePack";
import { ObstacleMap, type Box } from "./obstacles";

export const ARENA_WIDTH = 384;
export const ARENA_HEIGHT = 216;
const HERO_SPEED = 70; // pixels per second
const CONTACT_DISTANCE = 16; // a monster stops this close to the hero and winds up
// The hero attacks monsters within this angle of the way they face (cos 70°).
const FRONT_MIN_DOT = 0.34;
const TAP_RADIUS = 12; // tapping this close to a monster targets it
const EDGE = 12; // keep everyone this far inside the arena
// Everyone is a small circle at their feet for bumping into things.
const HERO_RADIUS = 5;
const MONSTER_RADIUS = 4;
const CHEST_REACH = 12; // the hero opens a chest this close to it
const CHEST_BLINK_MS = 3000; // a chest blinks for its last few seconds

type Facing = "Down" | "Side" | "Up";
type MonsterState =
  | "walking"
  | "windup" // flashing, about to strike
  | "fighting"
  | "knockback"
  | "dead";

// Something on screen: a sprite when the art is installed, a shape otherwise.
interface Actor {
  root: Phaser.GameObjects.Container;
  sprite?: Phaser.GameObjects.Sprite;
  shape?: Phaser.GameObjects.Shape;
  sheet?: SpriteSheet;
}

interface Monster extends Actor {
  spec: MonsterSpec;
  hp: number;
  state: MonsterState;
  facing: Facing;
  facingLeft: boolean; // side sprites face right; flip them to face left
  baseTint?: number;
  hpBar?: Phaser.GameObjects.Graphics;
  readyAt: number; // game time when it may wind up again
  windupEndsAt: number; // game time when its strike lands
  windupTween?: Phaser.Tweens.Tween;
  warning?: Phaser.GameObjects.Text; // the "!" above a winding-up monster
  // How it moves (see BEHAVIOR_MIX in rules.ts). Flankers, circlers and
  // wanderers turn into chasers once they've done their thing.
  behavior: MonsterBehavior;
  behaviorEndsAt: number; // game time: circlers and wanderers give up then
  side: 1 | -1; // which way flankers swing out and circlers go round
  flankOffset?: { x: number; y: number }; // flankers head here, from the hero
  wanderTo?: { x: number; y: number };
  // Its own way-finding map, when it isn't heading for the hero.
  paths?: Int16Array;
  pathsTo?: { x: number; y: number };
}

interface Chest {
  id: number;
  reward: ChestReward;
  image: Phaser.GameObjects.Sprite | Phaser.GameObjects.Rectangle;
  msLeft: number; // counts down only while no question is open
  opened: boolean;
}

// How monster colours are changed. HARD_LIGHT keeps the sprite's shading and
// gives bright colours, so the blue slime becomes a clear orange, purple or
// gold one (MULTIPLY goes muddy; OVERLAY washes out).
const RECOLOR_MODE = Phaser.TintModes.HARD_LIGHT;

// Which way something moving by (dx, dy) faces.
function facingFor(dx: number, dy: number): { facing: Facing; left: boolean } {
  if (Math.abs(dx) > Math.abs(dy)) return { facing: "Side", left: dx < 0 };
  return { facing: dy < 0 ? "Up" : "Down", left: false };
}

const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

export class ArenaScene extends Phaser.Scene {
  private readonly bridge: ArenaBridge;
  private readonly artInstalled: boolean; // checked before the game starts
  private artLoaded = false;
  private premiumArt = false; // the paid pack: lake, berry trees, logs...
  private obstacles = new ObstacleMap(ARENA_WIDTH, ARENA_HEIGHT, EDGE, []);
  // Every spot's distance to the hero, for monsters finding a way round
  // obstacles; remade when the hero moves.
  private heroPaths?: Int16Array;
  private heroPathsFrom = { x: -1000, y: -1000 };
  private walkPaths?: Int16Array; // the same, to where the student tapped
  private hero!: Actor;
  private facing: Facing = "Down";
  private keys?: Record<string, Phaser.Input.Keyboard.Key>;
  private walkTarget: Phaser.Math.Vector2 | null = null;
  private monsters: Monster[] = [];
  private chests: Chest[] = [];
  private fighting: Monster | null = null; // the monster whose question is open
  private fightMode: FightMode = "dodge";
  // Game time in ms. It stops while a question is open, so wind-ups,
  // cooldowns and a freeze chest's freeze don't run down during questions.
  private clock = 0;
  private frozenUntil = 0; // a freeze chest's freeze, in game time
  private frozenTinted = false;
  private heroReadyAt = 0; // game time when the hero can attack again
  private heroCooldownAfterFight = 0; // starts when the question closes
  private targetRing?: Phaser.GameObjects.Graphics;
  // Dashing. Recharging uses game time, so it pauses during questions too.
  private dashCharges = DASH_CHARGES;
  private nextDashAt = 0; // game time when the next charge comes back
  private dashing = false;
  private safeUntil = 0; // game time until which strikes miss
  private moveDir: [number, number] | null = null; // this frame's walk direction
  private hasShield = false;
  private shieldBubble?: Phaser.GameObjects.Graphics;
  private readonly windupMs: number;
  // Monsters due to appear while a question was open; they come in after it.
  private heldSpawns: MonsterSpec[] = [];
  private waveActive = false;
  private waitingToSpawn = 0; // monsters of this wave not on screen yet
  private over = false;
  private stopListening?: () => void;

  constructor(bridge: ArenaBridge, artInstalled: boolean, windupMs: number) {
    super("arena");
    this.bridge = bridge;
    this.artInstalled = artInstalled;
    this.windupMs = windupMs;
  }

  preload() {
    if (!this.artInstalled) return; // draw shapes instead
    const failed = new Set<string>();
    this.load.on("loaderror", (file: Phaser.Loader.File) =>
      failed.add(file.key),
    );
    this.load.setPath(THEME.basePath);
    const { ground, sheets, decor, scenery, paths, fences } = THEME;
    this.load.spritesheet(ground.key, ground.url, {
      frameWidth: ground.tileSize,
      frameHeight: ground.tileSize,
    });
    this.load.spritesheet(decor.key, decor.url, {
      frameWidth: decor.tileSize,
      frameHeight: decor.tileSize,
    });
    this.load.image(scenery.objects.key, scenery.objects.url);
    this.load.spritesheet(THEME.chest.key, THEME.chest.url, {
      frameWidth: THEME.chest.frameSize,
      frameHeight: THEME.chest.frameSize,
    });
    const { lake } = THEME;
    for (const frame of lake.frames) {
      this.load.spritesheet(frame.key, frame.url, {
        frameWidth: ground.tileSize,
        frameHeight: ground.tileSize,
      });
    }
    for (const tiles of [paths, fences, lake.lilies, lake.rock]) {
      this.load.spritesheet(tiles.key, tiles.url, {
        frameWidth: ground.tileSize,
        frameHeight: ground.tileSize,
      });
    }
    for (const sheet of Object.values(sheets)) {
      this.load.spritesheet(sheet.key, sheet.url, {
        frameWidth: sheet.frameWidth,
        frameHeight: sheet.frameHeight,
      });
    }
    this.load.once("complete", () => {
      const keys = [
        ground.key,
        decor.key,
        scenery.objects.key,
        paths.key,
        fences.key,
        THEME.chest.key,
        ...Object.values(sheets).map((s) => s.key),
      ];
      const loaded = (key: string) =>
        !failed.has(key) && this.textures.exists(key);
      this.artLoaded = keys.every(loaded);
      // The free pack has placeholders where the paid one has pictures.
      const check = scenery.objects.premiumCheck;
      this.premiumArt =
        this.artLoaded &&
        [
          ...lake.frames.map((f) => f.key),
          lake.lilies.key,
          lake.rock.key,
        ].every(loaded) &&
        this.textures.getPixelAlpha(check.x, check.y, scenery.objects.key) ===
          0;
    });
  }

  create() {
    if (this.artLoaded) this.createAnimations();
    this.obstacles = new ObstacleMap(
      ARENA_WIDTH,
      ARENA_HEIGHT,
      EDGE,
      this.artLoaded ? this.obstacleBoxes() : [],
    );
    this.drawGround();
    this.hero = this.makeHero();
    this.targetRing = this.add.graphics();
    this.shieldBubble = this.add.graphics();

    const keyboard = this.input.keyboard;
    if (keyboard) {
      // Don't swallow key presses: students type answers in the page too.
      keyboard.disableGlobalCapture();
      this.keys = keyboard.addKeys(
        "W,A,S,D,UP,DOWN,LEFT,RIGHT",
        false,
      ) as Record<string, Phaser.Input.Keyboard.Key>;
    }
    // Tap or click a monster in reach to attack it; anywhere else to walk there.
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      const tapped = this.monsterAt(pointer.worldX, pointer.worldY);
      if (tapped && !this.fighting && this.inReach(tapped)) {
        this.walkTarget = null;
        const hero = this.hero.root;
        this.face(tapped.root.x - hero.x, tapped.root.y - hero.y);
        this.heroAttack(tapped);
        return;
      }
      const spot = this.obstacles.nearestOpen(
        pointer.worldX,
        pointer.worldY,
        HERO_RADIUS,
      );
      if (!spot) return;
      this.walkTarget = new Phaser.Math.Vector2(spot.x, spot.y);
      this.walkPaths = this.obstacles.distancesTo(spot.x, spot.y, HERO_RADIUS);
    });

    this.stopListening = this.bridge.onCommand((command) =>
      this.handle(command),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      this.stopListening?.(),
    );
    this.events.once(Phaser.Scenes.Events.DESTROY, () =>
      this.stopListening?.(),
    );
    this.bridge.emit({
      type: "ready",
      artLoaded: this.artLoaded,
      premiumArt: this.premiumArt,
    });
    this.bridge.emit({ type: "dashes", charges: this.dashCharges });
  }

  // ---- Commands from React ----

  private handle(command: ArenaCommand) {
    switch (command.type) {
      case "spawnWave":
        this.spawnWave(command.monsters);
        break;
      case "attack":
        this.heroAttack();
        break;
      case "dash":
        this.dash();
        break;
      case "resolve":
        this.resolve(command.correct, command.critical);
        break;
      case "release":
        this.release();
        break;
      case "freeze":
        this.freeze(command.ms);
        break;
      case "dropChest":
        this.dropChest(command.id, command.reward);
        break;
      case "shield":
        this.hasShield = true;
        this.floatText(
          this.hero.root.x,
          this.hero.root.y - 18,
          "SHIELD!",
          "#1e6fb8",
        );
        break;
      case "heal":
        this.floatText(
          this.hero.root.x,
          this.hero.root.y - 18,
          "+HP",
          "#2e7d32",
        );
        break;
      case "gameOver":
        this.gameOver(command.won);
        break;
    }
  }

  private spawnWave(specs: MonsterSpec[]) {
    this.waveActive = true;
    this.waitingToSpawn = specs.length;
    specs.forEach((spec, index) => {
      // Spread monsters around the edges, a little apart in time.
      this.time.delayedCall(index * 700, () => {
        if (this.over) return;
        if (this.fighting) {
          this.heldSpawns.push(spec); // nothing new appears mid-question
          return;
        }
        this.waitingToSpawn -= 1;
        this.spawnMonster(spec);
      });
    });
  }

  private spawnMonster(spec: MonsterSpec) {
    const { x, y } = this.spawnPoint();
    this.monsters.push(this.makeMonster(spec, x, y));
  }

  private resolve(correct: boolean, critical: boolean) {
    const monster = this.fighting;
    if (!monster) return;
    if (this.fightMode === "dodge") {
      if (correct) {
        this.heroDodge();
        this.time.delayedCall(150, () => this.knockBack(monster, 36));
      } else {
        this.heroAttackOrHurt(monster, false);
        this.monsterLunge(monster);
        this.time.delayedCall(250, () => this.knockBack(monster, 44));
      }
      return;
    }
    // The hero attacked.
    this.heroCooldownAfterFight = correct
      ? HERO_COOLDOWN_MS.hit
      : HERO_COOLDOWN_MS.miss;
    if (!correct) {
      this.heroSwing(monster.root.x, monster.root.y);
      this.floatText(monster.root.x, monster.root.y - 14, "MISS", "#555555");
      return;
    }
    this.heroAttackOrHurt(monster, true);
    this.time.delayedCall(180, () => this.hit(monster));
    if (critical) {
      const other = this.nearestMonster(monster);
      if (other) {
        this.time.delayedCall(320, () => {
          this.floatText(
            other.root.x,
            other.root.y - 16,
            "CRITICAL!",
            "#b8860b",
          );
          this.hit(other);
        });
      }
    }
  }

  private release() {
    const fought = this.fighting;
    this.fighting = null;
    // The monster in the fight waits before it can strike again.
    if (fought && fought.state !== "dead") {
      fought.readyAt = this.clock + MONSTER_COOLDOWN_MS;
      if (fought.state === "fighting") fought.state = "walking";
    }
    if (this.heroCooldownAfterFight > 0) {
      this.heroReadyAt = this.clock + this.heroCooldownAfterFight;
      this.bridge.emit({
        type: "heroCooldown",
        ms: this.heroCooldownAfterFight,
      });
      this.heroCooldownAfterFight = 0;
    }
    for (const monster of this.monsters) {
      if (monster.state === "dead") continue;
      monster.sprite?.anims.resume();
      monster.windupTween?.resume();
      // A moment to get going again before the next strike.
      monster.readyAt = Math.max(
        monster.readyAt,
        this.clock + AFTER_QUESTION_GRACE_MS,
      );
      if (monster.state === "windup") {
        monster.windupEndsAt = Math.max(
          monster.windupEndsAt,
          this.clock + this.windupMs / 2,
        );
      }
    }
    const held = this.heldSpawns;
    this.heldSpawns = [];
    for (const spec of held) {
      this.waitingToSpawn -= 1;
      this.spawnMonster(spec);
    }
    this.checkWaveCleared();
  }

  private freeze(ms: number) {
    this.frozenUntil = this.clock + ms;
    this.frozenTinted = true;
    // Frozen monsters can't finish a strike.
    for (const monster of this.monsters) {
      if (monster.state === "windup") {
        this.endWindup(monster);
        monster.state = "walking";
      }
    }
    this.floatText(
      this.hero.root.x,
      this.hero.root.y - 18,
      "FREEZE!",
      "#1e6fb8",
    );
    for (const monster of this.monsters) this.tint(monster, 0x9fd3ff);
  }

  // Ends a freeze chest's freeze once its time is up (checked every frame).
  private thawIfDue() {
    if (!this.frozenTinted || this.fighting) return;
    if (this.clock < this.frozenUntil) return;
    this.frozenTinted = false;
    for (const monster of this.monsters) this.tint(monster, monster.baseTint);
  }

  private gameOver(won: boolean) {
    this.over = true;
    this.walkTarget = null;
    this.targetRing?.clear();
    this.monsters.forEach((m) => this.endWindup(m));
    if (won) {
      this.monsters
        .filter((m) => m.state !== "dead")
        .forEach((m) => this.kill(m));
      this.play(this.hero, `idle${this.facing}`);
    } else {
      if (!this.play(this.hero, "death")) {
        this.tweens.add({
          targets: this.hero.root,
          angle: 90,
          alpha: 0.5,
          duration: 400,
        });
      }
      for (const monster of this.monsters) {
        this.play(monster, `walk${monster.facing}`, false);
      }
    }
  }

  // ---- Every frame ----

  update(_time: number, deltaMs: number) {
    if (this.over || !this.hero) return;
    const dt = deltaMs / 1000;
    if (!this.fighting) this.clock += deltaMs;
    this.moveHero(dt);
    this.updateHeroPaths();
    this.moveMonsters(dt);
    this.updateChests(deltaMs);
    this.thawIfDue();
    this.rechargeDash();
    this.drawTargetRing();
    this.drawShield();
    for (const actor of [this.hero, ...this.monsters])
      actor.root.setDepth(actor.root.y);
  }

  private moveHero(dt: number) {
    const hero = this.hero.root;
    this.moveDir = null;
    if (this.dashing) return; // the dash tween moves the hero
    // The hero stands still and faces the monster during a fight.
    if (this.fighting) {
      this.walkTarget = null;
      this.face(this.fighting.root.x - hero.x, this.fighting.root.y - hero.y);
      this.play(this.hero, `idle${this.facing}`);
      return;
    }

    const k = this.keys;
    let dx = 0;
    let dy = 0;
    if (k) {
      dx =
        Number(k.RIGHT.isDown || k.D.isDown) -
        Number(k.LEFT.isDown || k.A.isDown);
      dy =
        Number(k.DOWN.isDown || k.S.isDown) - Number(k.UP.isDown || k.W.isDown);
    }
    if (dx || dy) {
      this.walkTarget = null; // keys win over tap-to-walk
    } else if (this.walkTarget) {
      const target = this.walkTarget;
      if (Math.hypot(target.x - hero.x, target.y - hero.y) < 2) {
        this.walkTarget = null;
      } else {
        // Round fences and trees if they're in the way.
        [dx, dy] = this.wayTo(
          hero.x,
          hero.y,
          target.x,
          target.y,
          HERO_RADIUS,
          this.walkPaths,
        );
      }
    }

    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      this.moveDir = [dx / length, dy / length];
      const step = Math.min(
        HERO_SPEED * dt,
        // Don't overshoot a tapped spot.
        this.walkTarget
          ? Math.hypot(this.walkTarget.x - hero.x, this.walkTarget.y - hero.y)
          : Infinity,
      );
      const to = this.obstacles.slide(
        hero.x,
        hero.y,
        (dx / length) * step,
        (dy / length) * step,
        HERO_RADIUS,
      );
      // Stuck against something on the way to a tapped spot: give up.
      if (this.walkTarget && to.x === hero.x && to.y === hero.y) {
        this.walkTarget = null;
      }
      hero.setPosition(to.x, to.y);
      this.face(dx, dy);
      this.play(this.hero, `walk${this.facing}`);
    } else {
      this.play(this.hero, `idle${this.facing}`);
    }
  }

  // Monsters find their way to the hero round obstacles. The map of
  // distances is only remade once the hero has moved a little.
  private updateHeroPaths() {
    const hero = this.hero.root;
    const from = this.heroPathsFrom;
    if (this.heroPaths && Math.hypot(hero.x - from.x, hero.y - from.y) < 4)
      return;
    this.heroPaths = this.obstacles.distancesTo(hero.x, hero.y, MONSTER_RADIUS);
    this.heroPathsFrom = { x: hero.x, y: hero.y };
  }

  // Which way to walk from (x, y) toward a goal: straight there if nothing's
  // in the way, otherwise along the paths map round obstacles.
  private wayTo(
    x: number,
    y: number,
    goalX: number,
    goalY: number,
    radius: number,
    paths?: Int16Array,
  ): [number, number] {
    const dx = goalX - x;
    const dy = goalY - y;
    const length = Math.hypot(dx, dy) || 1;
    const straight: [number, number] = [dx / length, dy / length];
    if (!paths || this.obstacles.clearPath(x, y, goalX, goalY, radius))
      return straight;
    return this.obstacles.downhill(paths, x, y, radius) ?? straight;
  }

  // Can a and b reach each other (no fence, tree or lake between them)?
  private canTouch(
    a: Phaser.GameObjects.Container,
    b: Phaser.GameObjects.Container,
  ) {
    return this.obstacles.clearPath(a.x, a.y, b.x, b.y, 0);
  }

  private moveMonsters(dt: number) {
    // Every monster stands still while a question is open, on every difficulty.
    if (this.fighting || this.clock < this.frozenUntil) return;
    const hero = this.hero.root;
    for (const monster of this.monsters) {
      if (this.fighting) return; // a strike just opened a question
      if (monster.state === "windup") {
        if (this.clock >= monster.windupEndsAt) {
          this.strike(monster);
        } else {
          // Gold "!" = press Attack now to parry (only with a shield).
          monster.warning?.setColor(
            this.canParry(monster) ? "#e0a800" : "#d62828",
          );
        }
        continue;
      }
      if (monster.state !== "walking") continue;
      const dx = hero.x - monster.root.x;
      const dy = hero.y - monster.root.y;
      const distance = Math.hypot(dx, dy);
      const { facing, left } = facingFor(dx, dy);
      monster.facing = facing;
      monster.facingLeft = left;
      // Next to the hero: wind up a strike once ready, otherwise wait there.
      if (
        distance <= CONTACT_DISTANCE * monster.root.scale &&
        this.canTouch(monster.root, hero)
      ) {
        if (this.clock >= monster.readyAt) this.windUp(monster);
        continue;
      }
      const goal = this.goalOf(monster);
      const step =
        monster.spec.speed *
        dt *
        (monster.behavior === "wander" ? WANDER_SPEED : 1);
      const [wx, wy] = goal
        ? this.wayTo(
            monster.root.x,
            monster.root.y,
            goal.x,
            goal.y,
            MONSTER_RADIUS,
            this.pathsFor(monster, goal),
          )
        : this.wayTo(
            monster.root.x,
            monster.root.y,
            hero.x,
            hero.y,
            MONSTER_RADIUS,
            this.heroPaths,
          );
      const to = this.obstacles.slide(
        monster.root.x,
        monster.root.y,
        wx * step,
        wy * step,
        MONSTER_RADIUS,
      );
      monster.root.setPosition(to.x, to.y);
      // Face the way it's walking (round a fence, that's not at the hero).
      const walking = facingFor(wx, wy);
      monster.facing = walking.facing;
      monster.facingLeft = walking.left;
      this.play(monster, `walk${walking.facing}`);
      monster.hpBar?.setPosition(monster.root.x, monster.root.y);
    }
  }

  // ---- How monsters move ----

  // Pick how a new monster moves, from its kind's mix in rules.ts.
  private pickBehavior(kind: MonsterKind): MonsterBehavior {
    const mix = Object.entries(BEHAVIOR_MIX[kind]) as [
      MonsterBehavior,
      number,
    ][];
    const total = mix.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = Math.random() * total;
    for (const [behavior, weight] of mix) {
      roll -= weight;
      if (roll < 0) return behavior;
    }
    return "chase";
  }

  // Where a monster is heading this frame; null = straight for the hero.
  private goalOf(monster: Monster): { x: number; y: number } | null {
    const hero = this.hero.root;
    const m = monster.root;
    const distance = Math.hypot(hero.x - m.x, hero.y - m.y);
    const chase = () => {
      monster.behavior = "chase";
      monster.paths = undefined;
      return null;
    };

    switch (monster.behavior) {
      case "chase":
        return null;

      case "flank": {
        // Head for a spot beside the hero (chosen when it appeared), then
        // close in from there.
        if (!monster.flankOffset) {
          const angle =
            Math.atan2(m.y - hero.y, m.x - hero.x) +
            (monster.side * Math.PI) / 2;
          monster.flankOffset = {
            x: Math.cos(angle) * FLANK_DISTANCE,
            y: Math.sin(angle) * FLANK_DISTANCE,
          };
        }
        const spot = this.obstacles.nearestOpen(
          hero.x + monster.flankOffset.x,
          hero.y + monster.flankOffset.y,
          MONSTER_RADIUS,
        );
        if (!spot || Math.hypot(spot.x - m.x, spot.y - m.y) < 14)
          return chase();
        return spot;
      }

      case "circle": {
        if (this.clock >= monster.behaviorEndsAt) return chase();
        // Aim a little further round a ring about the hero.
        const angle =
          Math.atan2(m.y - hero.y, m.x - hero.x) + monster.side * 0.6;
        const spot = this.obstacles.nearestOpen(
          hero.x + Math.cos(angle) * CIRCLE_DISTANCE,
          hero.y + Math.sin(angle) * CIRCLE_DISTANCE,
          MONSTER_RADIUS,
        );
        return spot ?? chase();
      }

      case "wander": {
        if (
          this.clock >= monster.behaviorEndsAt ||
          distance <= WANDER_NOTICE_DISTANCE
        ) {
          this.floatText(m.x, m.y - 14 * m.scale, "?!", "#d62828");
          return chase();
        }
        const to = monster.wanderTo;
        if (!to || Math.hypot(to.x - m.x, to.y - m.y) < 6) {
          monster.wanderTo = this.wanderSpot(m.x, m.y);
        }
        return monster.wanderTo ?? chase();
      }
    }
  }

  // Somewhere open within a short amble.
  private wanderSpot(x: number, y: number) {
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Phaser.Math.Between(30, 80);
      const spot = {
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance,
      };
      if (!this.obstacles.blocked(spot.x, spot.y, MONSTER_RADIUS)) return spot;
    }
    return undefined;
  }

  // A monster's own way-finding map to its goal, remade when the goal moves.
  private pathsFor(monster: Monster, goal: { x: number; y: number }) {
    const last = monster.pathsTo;
    if (
      !monster.paths ||
      !last ||
      Math.hypot(goal.x - last.x, goal.y - last.y) > 8
    ) {
      monster.paths = this.obstacles.distancesTo(
        goal.x,
        goal.y,
        MONSTER_RADIUS,
      );
      monster.pathsTo = { ...goal };
    }
    return monster.paths;
  }

  // ---- Monsters striking ----

  // The warning before a strike: the monster flashes and a "!" appears.
  private windUp(monster: Monster) {
    monster.state = "windup";
    monster.windupEndsAt = this.clock + this.windupMs;
    this.tint(monster, 0xff4d4d);
    monster.warning = this.floatLabel(
      monster.root.x,
      monster.root.y - 12 * monster.root.scale,
      "!",
    );
    if (!reducedMotion()) {
      monster.windupTween = this.tweens.add({
        targets: monster.root,
        scaleX: monster.root.scaleX * 1.15,
        scaleY: monster.root.scaleY * 0.9,
        duration: 140,
        yoyo: true,
        repeat: -1,
      });
    }
  }

  private endWindup(monster: Monster) {
    if (monster.windupTween) {
      monster.windupTween.stop();
      monster.windupTween = undefined;
      const scale = this.lookOf(monster.spec.kind).scale;
      monster.root.setScale(scale);
    }
    monster.warning?.destroy();
    monster.warning = undefined;
    if (!this.frozenTinted) this.tint(monster, monster.baseTint);
  }

  // The wind-up is over: still in reach means a question; otherwise it misses.
  private strike(monster: Monster) {
    this.endWindup(monster);
    const hero = this.hero.root;
    const distance = Phaser.Math.Distance.Between(
      hero.x,
      hero.y,
      monster.root.x,
      monster.root.y,
    );
    const safe = this.clock < this.safeUntil; // mid-dash
    if (
      !safe &&
      distance <= STRIKE_RANGE * monster.root.scale &&
      this.canTouch(monster.root, hero)
    ) {
      if (this.hasShield) {
        this.shieldBlock(monster);
      } else {
        this.startFight(monster, "dodge");
      }
      return;
    }
    monster.state = "walking";
    monster.readyAt = this.clock + MONSTER_COOLDOWN_MS / 2;
    this.monsterLunge(monster);
    this.floatText(hero.x, hero.y - 18, "Dodged!", "#2e7d32");
  }

  private startFight(monster: Monster, mode: FightMode) {
    if (monster.state === "windup") this.endWindup(monster);
    monster.state = "fighting";
    this.fighting = monster;
    this.fightMode = mode;
    this.walkTarget = null;
    this.targetRing?.clear();
    // Freeze everyone else mid-step until the question closes.
    for (const other of this.monsters) {
      if (other !== monster && other.state !== "dead") {
        other.sprite?.anims.pause();
        other.windupTween?.pause();
      }
    }
    this.bridge.emit({
      type: "engage",
      monsterId: monster.spec.id,
      kind: monster.spec.kind,
      mode,
    });
  }

  // ---- Shield and parry ----

  private canParry(monster: Monster) {
    if (!this.hasShield || monster.state !== "windup") return false;
    if (this.clock < monster.windupEndsAt - PARRY_WINDOW_MS) return false;
    const hero = this.hero.root;
    return (
      Phaser.Math.Distance.Between(
        hero.x,
        hero.y,
        monster.root.x,
        monster.root.y,
      ) <=
      STRIKE_RANGE * monster.root.scale
    );
  }

  // The shield takes the hit and breaks. No question, no damage.
  private shieldBlock(monster: Monster) {
    const hero = this.hero.root;
    this.hasShield = false;
    this.monsterLunge(monster);
    this.floatText(hero.x, hero.y - 18, "BLOCKED!", "#1e6fb8");
    this.shieldBurst();
    monster.state = "walking";
    monster.readyAt = this.clock + MONSTER_COOLDOWN_MS;
    this.time.delayedCall(150, () => this.knockBack(monster, 36));
    this.bridge.emit({ type: "shieldBroken" });
  }

  // A perfectly timed Attack: the shield holds and the hero gets a free attack.
  private parry(monster: Monster) {
    this.endWindup(monster);
    const hero = this.hero.root;
    this.face(monster.root.x - hero.x, monster.root.y - hero.y);
    this.heroSwing(monster.root.x, monster.root.y);
    this.slash(monster.root.x, monster.root.y);
    this.floatText(hero.x, hero.y - 18, "PARRY!", "#b8860b");
    if (!reducedMotion()) this.cameras.main.flash(120, 255, 230, 140);
    this.bridge.emit({ type: "parried" });
    this.startFight(monster, "attack");
  }

  // A pale blue bubble around the hero while they have a shield.
  private drawShield() {
    const bubble = this.shieldBubble;
    if (!bubble) return;
    bubble.clear();
    if (!this.hasShield || this.over) return;
    const hero = this.hero.root;
    bubble
      .lineStyle(1.5, 0x7fc8ff, 0.9)
      .fillStyle(0x7fc8ff, 0.15)
      .fillCircle(hero.x, hero.y - 2, 12)
      .strokeCircle(hero.x, hero.y - 2, 12)
      .setDepth(hero.y + 1);
  }

  private shieldBurst() {
    if (reducedMotion()) return;
    const hero = this.hero.root;
    for (let i = 0; i < 8; i++) {
      const bit = this.add
        .rectangle(hero.x, hero.y - 2, 3, 3, 0x7fc8ff)
        .setDepth(10001);
      const angle = (i / 8) * Math.PI * 2;
      this.tweens.add({
        targets: bit,
        x: hero.x + Math.cos(angle) * 16,
        y: hero.y - 2 + Math.sin(angle) * 16,
        alpha: 0,
        angle: 90,
        duration: 350,
        onComplete: () => bit.destroy(),
      });
    }
  }

  // ---- Dashing ----

  // A quick burst the way the hero is walking, or facing if standing still.
  private dash() {
    if (this.fighting || this.over || this.dashing || this.dashCharges <= 0)
      return;
    const hero = this.hero.root;
    const [dx, dy] = this.moveDir ?? this.facingVector();
    // Stops short of fences, trees and the lake.
    const { x: toX, y: toY } = this.obstacles.furthest(
      hero.x,
      hero.y,
      dx,
      dy,
      DASH_DISTANCE,
      HERO_RADIUS,
    );
    if (this.dashCharges === DASH_CHARGES) {
      this.nextDashAt = this.clock + DASH_RECHARGE_MS;
    }
    this.dashCharges -= 1;
    this.bridge.emit({ type: "dashes", charges: this.dashCharges });
    this.dashing = true;
    this.walkTarget = null;
    this.safeUntil = this.clock + DASH_SAFE_MS;
    this.face(dx, dy);
    this.play(this.hero, `walk${this.facing}`);
    this.dashTrail(hero.x, hero.y);
    this.tweens.add({
      targets: hero,
      x: toX,
      y: toY,
      duration: DASH_MS,
      ease: "Quad.easeOut",
      onComplete: () => {
        this.dashing = false;
      },
    });
  }

  // Charges come back one at a time.
  private rechargeDash() {
    if (this.dashCharges >= DASH_CHARGES || this.clock < this.nextDashAt)
      return;
    this.dashCharges += 1;
    this.nextDashAt = this.clock + DASH_RECHARGE_MS;
    this.bridge.emit({ type: "dashes", charges: this.dashCharges });
  }

  // Dust where the dash started, and a fading copy of the hero.
  private dashTrail(x: number, y: number) {
    if (reducedMotion()) return;
    for (let i = 0; i < 4; i++) {
      const puff = this.add
        .circle(x, y + 4, 2.5, 0xe8dcc4, 0.9)
        .setDepth(y - 1);
      const angle = Math.PI * (0.25 + i * 0.17);
      this.tweens.add({
        targets: puff,
        x: x - Math.cos(angle) * 8 * (i % 2 ? 1 : -1),
        y: y + 4 + Math.sin(angle) * 3,
        alpha: 0,
        duration: 300,
        onComplete: () => puff.destroy(),
      });
    }
    const { sprite } = this.hero;
    if (sprite) {
      const ghost = this.add
        .sprite(x, y + sprite.y, sprite.texture.key, sprite.frame.name)
        .setFlipX(sprite.flipX)
        .setAlpha(0.5)
        .setTint(0xffffff)
        .setTintMode(Phaser.TintModes.FILL)
        .setDepth(y - 1);
      this.tweens.add({
        targets: ghost,
        alpha: 0,
        duration: 220,
        onComplete: () => ghost.destroy(),
      });
    }
  }

  // ---- The hero attacking ----

  // Attack the monster in front of the hero (or the one tapped).
  private heroAttack(target: Monster | null = this.attackTarget()) {
    if (this.fighting || this.over) return;
    // With a shield, Attack at the end of a wind-up parries that monster
    // (whichever way the hero faces, and even while waiting to attack again).
    const parryable = this.monsters.find((m) => this.canParry(m));
    if (parryable) {
      this.parry(parryable);
      return;
    }
    if (this.clock < this.heroReadyAt) return;
    if (!target) {
      // Nothing in reach: a quick swing at the air.
      const hero = this.hero.root;
      const [fx, fy] = this.facingVector();
      this.heroSwing(hero.x + fx * 16, hero.y + fy * 16);
      this.heroReadyAt = this.clock + HERO_COOLDOWN_MS.whiff;
      this.bridge.emit({ type: "noTarget" });
      return;
    }
    this.startFight(target, "attack");
  }

  // The closest monster in reach and in front of the hero, if any.
  private attackTarget(): Monster | null {
    const hero = this.hero.root;
    const [fx, fy] = this.facingVector();
    let best: Monster | null = null;
    let bestDistance = Infinity;
    for (const monster of this.monsters) {
      if (monster.state === "dead" || !this.inReach(monster)) continue;
      const dx = monster.root.x - hero.x;
      const dy = monster.root.y - hero.y;
      const distance = Math.hypot(dx, dy) || 1;
      const inFront = (dx * fx + dy * fy) / distance >= FRONT_MIN_DOT;
      if (inFront && distance < bestDistance) {
        best = monster;
        bestDistance = distance;
      }
    }
    return best;
  }

  private inReach(monster: Monster) {
    const hero = this.hero.root;
    return (
      Phaser.Math.Distance.Between(
        hero.x,
        hero.y,
        monster.root.x,
        monster.root.y,
      ) <=
        ATTACK_RANGE + CONTACT_DISTANCE * (monster.root.scale - 1) &&
      this.canTouch(hero, monster.root)
    );
  }

  private monsterAt(x: number, y: number): Monster | null {
    return (
      this.monsters.find(
        (m) =>
          m.state !== "dead" &&
          Phaser.Math.Distance.Between(x, y, m.root.x, m.root.y) <=
            TAP_RADIUS * m.root.scale,
      ) ?? null
    );
  }

  // Which way the hero faces, as a unit vector.
  private facingVector(): [number, number] {
    if (this.facing === "Up") return [0, -1];
    if (this.facing === "Down") return [0, 1];
    return [this.facingLeft ? -1 : 1, 0];
  }

  // A ring under the monster the hero would attack: gold when ready, faint
  // while the hero is waiting to attack again.
  private drawTargetRing() {
    const ring = this.targetRing;
    if (!ring) return;
    ring.clear();
    if (this.fighting) return;
    const target = this.attackTarget();
    if (!target) return;
    const ready = this.clock >= this.heroReadyAt;
    const scale = target.root.scale;
    ring
      .lineStyle(2, ready ? 0xffd23f : 0xffffff, ready ? 1 : 0.4)
      .strokeEllipse(
        target.root.x,
        target.root.y + 5 * scale,
        20 * scale,
        8 * scale,
      )
      .setDepth(target.root.y - 1);
  }

  private heroSwing(towardX: number, towardY: number) {
    const hero = this.hero;
    this.face(towardX - hero.root.x, towardY - hero.root.y);
    if (!this.play(hero, `attack${this.facing}`, false)) {
      this.tweens.add({
        targets: hero.root,
        scale: 1.2,
        duration: 80,
        yoyo: true,
      });
    }
  }

  // A right answer to a strike: a little hop out of the way.
  private heroDodge() {
    const hero = this.hero.root;
    this.floatText(hero.x, hero.y - 18, "DODGE!", "#2e7d32");
    if (reducedMotion()) return;
    this.tweens.add({
      targets: hero,
      y: hero.y - 6,
      duration: 110,
      yoyo: true,
      ease: "Quad.easeOut",
    });
  }

  // ---- Streak chests ----

  private dropChest(id: number, reward: ChestReward) {
    if (this.over) return;
    const { x, y } = this.chestSpot();
    const { chest } = THEME;
    let image: Chest["image"];
    if (this.artLoaded) {
      image = this.add.sprite(x, y, chest.key, 0);
      if (reward === "freeze") image.setTint(chest.freezeTint);
    } else {
      image = this.add
        .rectangle(x, y, 12, 9, reward === "freeze" ? 0x7fb8e6 : 0x9c6b3c)
        .setStrokeStyle(1, 0xf2c94c);
    }
    image.setDepth(y + 4);
    // Drop in from above, then bob gently so it's easy to spot.
    image.setAlpha(0).setY(y - 20);
    this.tweens.add({
      targets: image,
      y,
      alpha: 1,
      duration: 350,
      ease: "Bounce.easeOut",
      onComplete: () => {
        if (reducedMotion()) return;
        this.tweens.add({
          targets: image,
          y: y - 2,
          duration: 500,
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      },
    });
    this.chests.push({ id, reward, image, msLeft: CHEST_MS, opened: false });
  }

  // Somewhere on open ground a short walk from the hero, inside the arena.
  private chestSpot() {
    const hero = this.hero.root;
    const margin = EDGE + 8;
    for (let attempt = 0; attempt < 20; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = Phaser.Math.Between(50, 110);
      const x = hero.x + Math.cos(angle) * distance;
      const y = hero.y + Math.sin(angle) * distance;
      if (
        x > margin &&
        x < ARENA_WIDTH - margin &&
        y > margin &&
        y < ARENA_HEIGHT - margin &&
        !this.obstacles.blocked(x, y, HERO_RADIUS + 2) &&
        (!this.heroPaths || this.obstacles.canReach(this.heroPaths, x, y))
      )
        return { x, y };
    }
    return { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 };
  }

  private updateChests(deltaMs: number) {
    const hero = this.hero.root;
    for (const chest of this.chests) {
      if (chest.opened) continue;
      const near =
        Phaser.Math.Distance.Between(
          hero.x,
          hero.y,
          chest.image.x,
          chest.image.y,
        ) <= CHEST_REACH;
      if (near && !this.fighting) {
        this.openChest(chest);
        continue;
      }
      if (this.fighting) continue; // the clock stops during a question
      chest.msLeft -= deltaMs;
      if (chest.msLeft <= 0) {
        this.removeChest(chest);
      } else if (chest.msLeft < CHEST_BLINK_MS) {
        chest.image.setVisible(Math.floor(chest.msLeft / 150) % 2 === 0);
      }
    }
  }

  private openChest(chest: Chest) {
    chest.opened = true;
    const { image } = chest;
    image.setVisible(true);
    this.tweens.killTweensOf(image);
    // React decides what's inside and answers with "heal", "shield" or
    // "freeze", which show their own label.
    this.bridge.emit({
      type: "chestOpened",
      id: chest.id,
      reward: chest.reward,
    });
    // Play the lid opening frame by frame, then fade away.
    const frames = THEME.chest.openFrames;
    if (image instanceof Phaser.GameObjects.Sprite) {
      for (let frame = 1; frame < frames; frame++) {
        this.time.delayedCall(frame * 80, () => image.setFrame(frame));
      }
    }
    this.time.delayedCall(frames * 80 + 500, () => this.removeChest(chest));
  }

  private removeChest(chest: Chest) {
    this.chests = this.chests.filter((c) => c !== chest);
    this.tweens.killTweensOf(chest.image);
    this.tweens.add({
      targets: chest.image,
      alpha: 0,
      duration: 250,
      onComplete: () => chest.image.destroy(),
    });
  }

  // ---- Fighting ----

  private hit(monster: Monster) {
    if (monster.state === "dead") return;
    this.endWindup(monster);
    monster.readyAt = this.clock + MONSTER_COOLDOWN_MS;
    monster.hp -= 1;
    this.drawHpBar(monster);
    if (monster.hp <= 0) {
      this.kill(monster);
    } else {
      this.play(monster, `hurt${monster.facing}`, false);
      this.knockBack(monster, 36);
    }
  }

  private kill(monster: Monster) {
    this.endWindup(monster);
    monster.state = "dead";
    monster.hpBar?.destroy();
    this.poof(monster.root.x, monster.root.y);
    const remove = () => {
      monster.root.destroy();
      this.monsters = this.monsters.filter((m) => m !== monster);
      if (!this.fighting) this.checkWaveCleared();
    };
    if (this.play(monster, "death", false)) {
      monster.sprite!.once(Phaser.Animations.Events.ANIMATION_COMPLETE, remove);
    } else {
      this.tweens.add({
        targets: monster.root,
        scale: 0,
        alpha: 0,
        duration: 250,
        onComplete: remove,
      });
    }
  }

  private knockBack(monster: Monster, distance: number) {
    if (monster.state === "dead") return;
    monster.state = "knockback";
    const hero = this.hero.root;
    const angle = Math.atan2(monster.root.y - hero.y, monster.root.x - hero.x);
    const to = this.obstacles.furthest(
      monster.root.x,
      monster.root.y,
      Math.cos(angle),
      Math.sin(angle),
      distance,
      MONSTER_RADIUS,
    );
    this.tweens.add({
      targets: monster.root,
      x: to.x,
      y: to.y,
      duration: 260,
      ease: "Quad.easeOut",
      onUpdate: () =>
        monster.hpBar?.setPosition(monster.root.x, monster.root.y),
      onComplete: () => {
        if (monster.state === "knockback") monster.state = "walking";
      },
    });
  }

  private heroAttackOrHurt(monster: Monster, attacking: boolean) {
    const hero = this.hero;
    if (attacking) {
      this.face(monster.root.x - hero.root.x, monster.root.y - hero.root.y);
      if (!this.play(hero, `attack${this.facing}`, false)) {
        this.tweens.add({
          targets: hero.root,
          scale: 1.3,
          duration: 90,
          yoyo: true,
        });
      }
      this.slash(monster.root.x, monster.root.y);
      return;
    }
    this.time.delayedCall(150, () => {
      this.tint(hero, 0xff6b6b);
      this.time.delayedCall(220, () => this.tint(hero, undefined));
      if (!reducedMotion()) this.cameras.main.shake(160, 0.012);
    });
  }

  private monsterLunge(monster: Monster) {
    const hero = this.hero.root;
    this.play(monster, `attack${monster.facing}`, false);
    this.tweens.add({
      targets: monster.root,
      x: monster.root.x + (hero.x - monster.root.x) * 0.4,
      y: monster.root.y + (hero.y - monster.root.y) * 0.4,
      duration: 120,
      yoyo: true,
    });
  }

  private checkWaveCleared() {
    if (!this.waveActive || this.over || this.fighting) return;
    if (this.monsters.length === 0 && this.waitingToSpawn === 0) {
      this.waveActive = false;
      this.bridge.emit({ type: "waveCleared" });
    }
  }

  // ---- Making things ----

  private createAnimations() {
    const { lake } = THEME;
    const waterFrames = new Set(lake.tiles.map((t) => t.frame));
    for (const frame of waterFrames) {
      this.anims.create({
        key: `water-${frame}`,
        frames: lake.frames.map((f) => ({ key: f.key, frame })),
        frameRate: lake.frameRate,
        repeat: -1,
      });
    }
    this.anims.create({
      key: lake.rock.key,
      frames: this.anims.generateFrameNumbers(lake.rock.key, {
        start: 0,
        end: lake.rock.frames - 1,
      }),
      frameRate: lake.frameRate,
      repeat: -1,
    });
    for (const sheet of Object.values(THEME.sheets) as SpriteSheet[]) {
      for (const [name, anim] of Object.entries(sheet.animations)) {
        const start = anim.row * sheet.columns;
        this.anims.create({
          key: `${sheet.key}-${name}`,
          frames: this.anims.generateFrameNumbers(sheet.key, {
            start,
            end: start + anim.frames - 1,
          }),
          frameRate: anim.frameRate,
          repeat: anim.repeat ? -1 : 0,
        });
      }
    }
  }

  private drawGround() {
    const { ground } = THEME;
    if (this.artLoaded) {
      this.add
        .tileSprite(0, 0, ARENA_WIDTH, ARENA_HEIGHT, ground.key, ground.frame)
        .setOrigin(0)
        .setDepth(-1000);
      this.drawPathsAndFences();
      if (this.premiumArt) this.drawLake();
      this.drawGroundDetails();
      this.drawScenery();
    } else {
      this.add
        .rectangle(0, 0, ARENA_WIDTH, ARENA_HEIGHT, THEME.groundColor)
        .setOrigin(0)
        .setDepth(-1000);
      // A few darker grass tufts so movement is visible.
      for (let i = 0; i < 60; i++) {
        this.add
          .rectangle(
            Phaser.Math.Between(0, ARENA_WIDTH),
            Phaser.Math.Between(0, ARENA_HEIGHT),
            2,
            3,
            0x4f8a36,
          )
          .setDepth(-999);
      }
    }
  }

  // The road, footpath and fences from the theme, on the 16px grid.
  private drawPathsAndFences() {
    const size = THEME.ground.tileSize;
    for (const { col, row, frame } of THEME.paths.tiles) {
      this.add
        .image(col * size, row * size, THEME.paths.key, frame)
        .setOrigin(0)
        .setDepth(-999);
    }
    // Fences stand up, so they're sorted with the characters (by their base).
    for (const { col, row, frame } of THEME.fences.runs.flatMap(fenceTiles)) {
      this.add
        .image(col * size, (row + 1) * size, THEME.fences.key, frame)
        .setOrigin(0, 1)
        .setDepth((row + 1) * size - 4);
    }
  }

  // Grass tufts and dirt patches, on the 16px grid, at random spots
  // (never on the road, footpath or fences).
  private drawGroundDetails() {
    const { decor } = THEME;
    const columns = Math.ceil(ARENA_WIDTH / decor.tileSize);
    const rows = Math.ceil(ARENA_HEIGHT / decor.tileSize);
    const used = new Set<number>(
      [
        ...THEME.paths.tiles,
        ...THEME.fences.runs.flatMap(fenceTiles),
        ...(this.premiumArt ? THEME.lake.tiles : []),
      ].map(({ col, row }) => row * columns + col),
    );
    const place = (frames: number[], count: number, depth: number) => {
      for (let i = 0; i < count; i++) {
        const cell = Phaser.Math.Between(0, columns * rows - 1);
        if (used.has(cell)) continue;
        used.add(cell);
        this.add
          .image(
            (cell % columns) * decor.tileSize,
            Math.floor(cell / columns) * decor.tileSize,
            decor.key,
            Phaser.Utils.Array.GetRandom(frames),
          )
          .setOrigin(0)
          .setDepth(depth);
      }
    };
    place(decor.dirtPatches, decor.patchCount, -998);
    place(decor.grassTufts, decor.tuftCount, -997);
  }

  // Trees, bushes and rocks. Sorted by their base, like the characters, so a
  // monster walking behind a tree is hidden by it.
  private drawScenery() {
    const { objects, layout } = THEME.scenery;
    const texture = this.textures.get(objects.key);
    for (const [name, r] of Object.entries(objects.regions)) {
      if (!texture.has(name)) texture.add(name, 0, r.x, r.y, r.width, r.height);
    }
    for (const item of layout) {
      if (this.isPremium(item.object) && !this.premiumArt) continue;
      this.add
        .image(item.x, item.y, objects.key, item.object)
        .setOrigin(0.5, 1)
        .setDepth(item.y - 4); // a little in front of whoever stands at its base
    }
  }

  private isPremium(name: string) {
    const region = (
      THEME.scenery.objects.regions as Record<string, SceneryObject>
    )[name];
    return region?.premium === true;
  }

  // The rippling lake, then lily pads and a rock on top.
  private drawLake() {
    const { lake } = THEME;
    const size = THEME.ground.tileSize;
    const still = reducedMotion();
    for (const { col, row, frame } of lake.tiles) {
      const tile = this.add
        .sprite(col * size, row * size, lake.frames[0].key, frame)
        .setOrigin(0)
        .setDepth(-996);
      if (!still) tile.play(`water-${frame}`);
    }
    for (const { col, row, frame } of lake.lilies.tiles) {
      this.add
        .image(col * size, row * size, lake.lilies.key, frame)
        .setOrigin(0)
        .setDepth(-995);
    }
    const rock = this.add
      .sprite(lake.rock.col * size, lake.rock.row * size, lake.rock.key, 0)
      .setOrigin(0)
      .setDepth(-995);
    if (!still) rock.play(lake.rock.key);
  }

  // Everything that blocks walking: fences, the solid part of each piece of
  // scenery, and the lake (just inside its grassy bank).
  private obstacleBoxes(): Box[] {
    const size = THEME.ground.tileSize;
    const boxes: Box[] = THEME.fences.runs.map(
      ({ firstCol, lastCol, row }) => ({
        // The posts' feet, from the first post to the last.
        left: firstCol * size + 3,
        right: (lastCol + 1) * size - 3,
        top: (row + 1) * size - 7,
        bottom: (row + 1) * size - 1,
      }),
    );
    const regions = THEME.scenery.objects.regions as Record<
      string,
      SceneryObject
    >;
    for (const item of THEME.scenery.layout) {
      const { solid, premium } = regions[item.object];
      if (!solid || (premium && !this.premiumArt)) continue;
      boxes.push({
        left: item.x - solid.width / 2,
        right: item.x + solid.width / 2,
        top: item.y - solid.lift - solid.height,
        bottom: item.y - solid.lift,
      });
    }
    if (this.premiumArt) {
      const { lake } = THEME;
      boxes.push({
        left: lake.col * size + 4,
        right: (lake.col + lake.columns) * size - 4,
        top: lake.row * size + 5,
        bottom: (lake.row + lake.rows) * size - 3,
      });
    }
    return boxes;
  }

  private makeHero(): Actor {
    const root = this.add.container(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
    const sheet = THEME.sheets.hero;
    if (this.artLoaded) {
      const sprite = this.add.sprite(0, sheet.offsetY, sheet.key);
      root.add(sprite);
      const actor = { root, sprite, sheet };
      this.play(actor, "idleDown");
      return actor;
    }
    const shape = this.add
      .circle(0, 0, 7, 0x4682b4)
      .setStrokeStyle(2, 0xffffff);
    root.add(shape);
    return { root, shape };
  }

  private makeMonster(spec: MonsterSpec, x: number, y: number): Monster {
    const look = this.lookOf(spec.kind);
    const root = this.add.container(x, y).setScale(look.scale);
    const behavior = this.pickBehavior(spec.kind as MonsterKind);
    const [min, max] =
      behavior === "circle"
        ? [CIRCLE_MS.min, CIRCLE_MS.max]
        : [WANDER_MS.min, WANDER_MS.max];
    const monster: Monster = {
      root,
      spec,
      hp: spec.hp,
      state: "walking",
      facing: "Down",
      facingLeft: false,
      baseTint: look.tint,
      readyAt: 0,
      windupEndsAt: 0,
      behavior,
      behaviorEndsAt: this.clock + Phaser.Math.Between(min, max),
      side: Math.random() < 0.5 ? 1 : -1,
    };
    if (this.artLoaded) {
      const sheet = THEME.sheets[look.sheet];
      monster.sheet = sheet;
      monster.sprite = this.add.sprite(0, sheet.offsetY, sheet.key);
      root.add(monster.sprite);
      this.tint(monster, look.tint);
      this.play(monster, "walkDown");
    } else {
      monster.shape = this.add
        .ellipse(0, 2, 14, 10, look.placeholderColor)
        .setStrokeStyle(1, 0x333333);
      root.add(monster.shape);
    }
    if (spec.hp > 1) {
      monster.hpBar = this.add.graphics().setDepth(10000);
      this.drawHpBar(monster);
    }
    // Pop in.
    root.setAlpha(0);
    this.tweens.add({ targets: root, alpha: 1, duration: 300 });
    return monster;
  }

  // How a monster kind looks with the art that's installed.
  private lookOf(kind: string): MonsterLook {
    const look = THEME.monsters[kind as MonsterKind];
    if (look.freeArt && !this.premiumArt) return { ...look, ...look.freeArt };
    return look;
  }

  private drawHpBar(monster: Monster) {
    const bar = monster.hpBar;
    if (!bar) return;
    const width = 24;
    const top = -16 * monster.root.scale;
    bar.clear();
    bar.fillStyle(0x222222).fillRect(-width / 2 - 1, top - 1, width + 2, 5);
    bar
      .fillStyle(0xd9534f)
      .fillRect(
        -width / 2,
        top,
        (width * Math.max(monster.hp, 0)) / monster.spec.hp,
        3,
      );
    bar.setPosition(monster.root.x, monster.root.y);
  }

  // ---- Small helpers ----

  // Plays an animation if the art is installed. Returns false if it couldn't.
  private play(actor: Actor, name: string, ignoreIfPlaying = true): boolean {
    if (!actor.sprite || !actor.sheet) return false;
    const key = `${actor.sheet.key}-${name}`;
    if (!this.anims.exists(key)) return false;
    // Don't cut off an attack or hurt animation with idle/walk.
    const current = actor.sprite.anims.currentAnim;
    const busy =
      actor.sprite.anims.isPlaying &&
      current &&
      !current.repeat &&
      current.key !== key;
    if (busy && /-(idle|walk)/.test(key)) return true;
    actor.sprite.play(key, ignoreIfPlaying);
    const turned =
      actor === this.hero
        ? { facing: this.facing, left: this.facingLeft }
        : {
            facing: (actor as Monster).facing,
            left: (actor as Monster).facingLeft,
          };
    actor.sprite.setFlipX(turned.facing === "Side" && turned.left);
    return true;
  }

  private facingLeft = false;
  private face(dx: number, dy: number) {
    const { facing, left } = facingFor(dx, dy);
    this.facing = facing;
    if (facing === "Side") this.facingLeft = left;
  }

  // Recolours a monster (keeping its shading) or flashes the hero a colour.
  private tint(actor: Actor, color: number | undefined) {
    if (actor.sprite) {
      if (color === undefined) {
        actor.sprite.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
      } else {
        actor.sprite
          .setTint(color)
          .setTintMode(
            actor === this.hero ? Phaser.TintModes.MULTIPLY : RECOLOR_MODE,
          );
      }
    } else if (actor.shape) {
      actor.shape.setAlpha(color === undefined ? 1 : 0.6);
    }
  }

  private nearestMonster(except: Monster): Monster | null {
    let best: Monster | null = null;
    let bestDistance = Infinity;
    for (const monster of this.monsters) {
      if (monster === except || monster.state === "dead") continue;
      const distance = Phaser.Math.Distance.Between(
        except.root.x,
        except.root.y,
        monster.root.x,
        monster.root.y,
      );
      if (distance < bestDistance) {
        best = monster;
        bestDistance = distance;
      }
    }
    return best;
  }

  // A spot by the edge that isn't in a tree and can reach the hero.
  private spawnPoint() {
    for (let attempt = 0; attempt < 40; attempt++) {
      const { x, y } = this.randomEdgePoint();
      if (
        !this.obstacles.blocked(x, y, MONSTER_RADIUS) &&
        (!this.heroPaths || this.obstacles.canReach(this.heroPaths, x, y))
      )
        return { x, y };
    }
    return this.randomEdgePoint();
  }

  private randomEdgePoint() {
    const side = Phaser.Math.Between(0, 3);
    const x = Phaser.Math.Between(EDGE, ARENA_WIDTH - EDGE);
    const y = Phaser.Math.Between(EDGE, ARENA_HEIGHT - EDGE);
    if (side === 0) return { x, y: EDGE };
    if (side === 1) return { x, y: ARENA_HEIGHT - EDGE };
    if (side === 2) return { x: EDGE, y };
    return { x: ARENA_WIDTH - EDGE, y };
  }

  private slash(x: number, y: number) {
    const arc = this.add
      .arc(x, y, 10, 200, 340, false)
      .setStrokeStyle(2, 0xffffff)
      .setDepth(10001);
    arc.isFilled = false;
    this.tweens.add({
      targets: arc,
      scale: 1.6,
      alpha: 0,
      duration: 220,
      onComplete: () => arc.destroy(),
    });
  }

  private poof(x: number, y: number) {
    for (let i = 0; i < 6; i++) {
      const puff = this.add.circle(x, y, 3, 0xffffff, 0.9).setDepth(10001);
      const angle = (i / 6) * Math.PI * 2;
      this.tweens.add({
        targets: puff,
        x: x + Math.cos(angle) * 12,
        y: y + Math.sin(angle) * 12,
        alpha: 0,
        scale: 0.3,
        duration: 350,
        onComplete: () => puff.destroy(),
      });
    }
  }

  // A "!" that stays above a monster until removed.
  private floatLabel(x: number, y: number, text: string) {
    return this.add
      .text(x, y, text, {
        fontFamily: "system-ui, sans-serif",
        fontSize: "12px",
        fontStyle: "bold",
        color: "#d62828",
        stroke: "#ffffff",
        strokeThickness: 3,
        resolution: 4,
      })
      .setOrigin(0.5)
      .setDepth(10002);
  }

  private floatText(x: number, y: number, text: string, color: string) {
    const label = this.add
      .text(x, y, text, {
        fontFamily: "system-ui, sans-serif",
        fontSize: "10px",
        fontStyle: "bold",
        color,
        stroke: "#ffffff",
        strokeThickness: 3,
        resolution: 4,
      })
      .setOrigin(0.5)
      .setDepth(10002);
    this.tweens.add({
      targets: label,
      y: y - 14,
      alpha: 0,
      duration: 900,
      onComplete: () => label.destroy(),
    });
  }
}
