// Integrates Phaser (open source game engine); scene logic from scratch.
// Draws the forest clearing, moves the hero and monsters, and tells React
// when a monster reaches the hero. React decides everything else.

import Phaser from "phaser";
import type { ArenaBridge, ArenaCommand, MonsterSpec } from "../bridge";
import {
  CHEST_MS,
  PACE_SPEED,
  type ChestReward,
  type MonsterKind,
  type Pace,
} from "../rules";
import { THEME, type SpriteSheet } from "../themePack";

export const ARENA_WIDTH = 384;
export const ARENA_HEIGHT = 216;
const HERO_SPEED = 70; // pixels per second
const CONTACT_DISTANCE = 16; // a monster this close to the hero starts a fight
const EDGE = 12; // keep everyone this far inside the arena
const CHEST_REACH = 12; // the hero opens a chest this close to it
const CHEST_BLINK_MS = 3000; // a chest blinks for its last few seconds

type Facing = "Down" | "Side" | "Up";
type MonsterState = "walking" | "waiting" | "fighting" | "knockback" | "dead";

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
  private readonly pace: Pace;
  private readonly artInstalled: boolean; // checked before the game starts
  private artLoaded = false;
  private hero!: Actor;
  private facing: Facing = "Down";
  private keys?: Record<string, Phaser.Input.Keyboard.Key>;
  private walkTarget: Phaser.Math.Vector2 | null = null;
  private monsters: Monster[] = [];
  private chests: Chest[] = [];
  private fighting: Monster | null = null; // the monster whose question is open
  private frozenUntil = 0;
  private waveActive = false;
  private waitingToSpawn = 0; // monsters of this wave not on screen yet
  private over = false;
  private stopListening?: () => void;

  constructor(bridge: ArenaBridge, pace: Pace, artInstalled: boolean) {
    super("arena");
    this.bridge = bridge;
    this.pace = pace;
    this.artInstalled = artInstalled;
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
    for (const tiles of [paths, fences]) {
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
      this.artLoaded = keys.every(
        (key) => !failed.has(key) && this.textures.exists(key),
      );
    });
  }

  create() {
    if (this.artLoaded) this.createAnimations();
    this.drawGround();
    this.hero = this.makeHero();

    const keyboard = this.input.keyboard;
    if (keyboard) {
      // Don't swallow key presses: students type answers in the page too.
      keyboard.disableGlobalCapture();
      this.keys = keyboard.addKeys(
        "W,A,S,D,UP,DOWN,LEFT,RIGHT",
        false,
      ) as Record<string, Phaser.Input.Keyboard.Key>;
    }
    // Tap or click to walk there.
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      this.walkTarget = new Phaser.Math.Vector2(pointer.worldX, pointer.worldY);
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
    this.bridge.emit({ type: "ready", artLoaded: this.artLoaded });
  }

  // ---- Commands from React ----

  private handle(command: ArenaCommand) {
    switch (command.type) {
      case "spawnWave":
        this.spawnWave(command.monsters);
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
        this.waitingToSpawn -= 1;
        if (this.over) return;
        const { x, y } = this.randomEdgePoint();
        this.monsters.push(this.makeMonster(spec, x, y));
      });
    });
  }

  private resolve(correct: boolean, critical: boolean) {
    const monster = this.fighting;
    if (!monster) return;
    this.heroAttackOrHurt(monster, correct);
    if (correct) {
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
    } else {
      this.monsterLunge(monster);
      this.time.delayedCall(250, () => this.knockBack(monster, 44));
    }
  }

  private release() {
    this.fighting = null;
    for (const monster of this.monsters) {
      if (monster.state === "waiting") monster.state = "walking";
    }
    this.checkWaveCleared();
  }

  private freeze(ms: number) {
    this.frozenUntil = this.time.now + ms;
    this.floatText(
      this.hero.root.x,
      this.hero.root.y - 18,
      "FREEZE!",
      "#1e6fb8",
    );
    for (const monster of this.monsters) this.tint(monster, 0x9fd3ff);
    this.time.delayedCall(ms, () => {
      for (const monster of this.monsters) this.tint(monster, monster.baseTint);
    });
  }

  private gameOver(won: boolean) {
    this.over = true;
    this.walkTarget = null;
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
    this.moveHero(dt);
    this.moveMonsters(dt);
    this.updateChests(deltaMs);
    for (const actor of [this.hero, ...this.monsters])
      actor.root.setDepth(actor.root.y);
  }

  private moveHero(dt: number) {
    const hero = this.hero.root;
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
      dx = this.walkTarget.x - hero.x;
      dy = this.walkTarget.y - hero.y;
      if (Math.hypot(dx, dy) < 2) {
        this.walkTarget = null;
        dx = dy = 0;
      }
    }

    if (dx || dy) {
      const length = Math.hypot(dx, dy);
      hero.x = Phaser.Math.Clamp(
        hero.x + (dx / length) * HERO_SPEED * dt,
        EDGE,
        ARENA_WIDTH - EDGE,
      );
      hero.y = Phaser.Math.Clamp(
        hero.y + (dy / length) * HERO_SPEED * dt,
        EDGE,
        ARENA_HEIGHT - EDGE,
      );
      this.face(dx, dy);
      this.play(this.hero, `walk${this.facing}`);
    } else {
      this.play(this.hero, `idle${this.facing}`);
    }
  }

  private moveMonsters(dt: number) {
    if (this.time.now < this.frozenUntil) return;
    const hero = this.hero.root;
    const pace = this.fighting ? PACE_SPEED[this.pace] : 1;
    for (const monster of this.monsters) {
      if (monster.state !== "walking") continue;
      const dx = hero.x - monster.root.x;
      const dy = hero.y - monster.root.y;
      const distance = Math.hypot(dx, dy);
      if (distance <= CONTACT_DISTANCE * monster.root.scale) {
        if (this.fighting) {
          monster.state = "waiting"; // its turn comes after the current fight
        } else {
          this.startFight(monster);
        }
        continue;
      }
      const step = monster.spec.speed * pace * dt;
      monster.root.x += (dx / distance) * step;
      monster.root.y += (dy / distance) * step;
      const { facing, left } = facingFor(dx, dy);
      monster.facing = facing;
      monster.facingLeft = left;
      this.play(monster, `walk${facing}`);
      monster.hpBar?.setPosition(monster.root.x, monster.root.y);
    }
  }

  private startFight(monster: Monster) {
    monster.state = "fighting";
    this.fighting = monster;
    this.bridge.emit({
      type: "engage",
      monsterId: monster.spec.id,
      kind: monster.spec.kind,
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
        y < ARENA_HEIGHT - margin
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
    // React answers with "heal" or "freeze", which show their own label.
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
    this.tweens.add({
      targets: monster.root,
      x: Phaser.Math.Clamp(
        monster.root.x + Math.cos(angle) * distance,
        EDGE,
        ARENA_WIDTH - EDGE,
      ),
      y: Phaser.Math.Clamp(
        monster.root.y + Math.sin(angle) * distance,
        EDGE,
        ARENA_HEIGHT - EDGE,
      ),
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
    for (const { col, row, frame } of THEME.fences.tiles) {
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
      [...THEME.paths.tiles, ...THEME.fences.tiles].map(
        ({ col, row }) => row * columns + col,
      ),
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
      this.add
        .image(item.x, item.y, objects.key, item.object)
        .setOrigin(0.5, 1)
        .setDepth(item.y - 4); // a little in front of whoever stands at its base
    }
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
    const look = THEME.monsters[spec.kind as MonsterKind];
    const root = this.add.container(x, y).setScale(look.scale);
    const monster: Monster = {
      root,
      spec,
      hp: spec.hp,
      state: "walking",
      facing: "Down",
      facingLeft: false,
      baseTint: look.tint,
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
