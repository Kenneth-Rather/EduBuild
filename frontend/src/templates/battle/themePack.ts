// From scratch: which art Monster Battle uses and how its sprite sheets are laid out.
// Art: "Mystic Woods" by Game Endeavor (free version, non-commercial use).
// The files are NOT in git (the licence doesn't allow sharing them); see
// frontend/public/assets/README.md for how to install them.
// Later, AI-generated art for the teacher's theme can replace this object.
//
// The free pack has the hero and a slime. Its skeleton sheet is only a
// "Premium Version!" placeholder, so every monster is a slime variant for now.
// With the premium pack, add a skeleton sheet (same layout as the slime, on a
// 48x48 grid, 6 columns) and point a monster's `sheet` at it.

import type { MonsterKind } from "./rules";

export interface SheetAnimation {
  row: number; // row of the sprite sheet (0 = top)
  frames: number; // frames in that row, from the left
  frameRate: number;
  repeat: boolean;
}

export interface SpriteSheet {
  key: string;
  url: string; // relative to basePath
  frameWidth: number;
  frameHeight: number;
  columns: number; // frames per row in the image
  // The character isn't centred in its frame; this moves it so its middle
  // is where the game thinks it is.
  offsetY: number;
  animations: Record<string, SheetAnimation>;
}

// A rectangle cut out of an image (pixels), for things bigger than one tile.
export interface ImageRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

// A tree, rock etc. placed in the arena. (x, y) is where its base touches the
// ground, in arena pixels (the arena is 384 x 216).
export interface SceneryItem {
  object: string; // a name from THEME.scenery.objects.regions
  x: number;
  y: number;
}

// How a monster kind looks: which sheet, how big, and what colour.
export interface MonsterLook {
  sheet: "slime";
  scale: number;
  tint?: number; // recolour (keeps the shading); undefined = original colours
  placeholderColor: number; // used when the art isn't installed
}

const loop = (row: number, frames: number, frameRate = 8): SheetAnimation => ({
  row,
  frames,
  frameRate,
  repeat: true,
});
const once = (row: number, frames: number, frameRate = 12): SheetAnimation => ({
  row,
  frames,
  frameRate,
  repeat: false,
});

const MONSTER_LOOKS: Record<MonsterKind, MonsterLook> = {
  slime: { sheet: "slime", scale: 1, placeholderColor: 0x5b9bd5 },
  fireSlime: {
    sheet: "slime",
    scale: 1,
    tint: 0xff5a2a,
    placeholderColor: 0xff7a45,
  },
  bigSlime: {
    sheet: "slime",
    scale: 1.5,
    tint: 0x9b59ff,
    placeholderColor: 0x8e5cd9,
  },
  slimeKing: {
    sheet: "slime",
    scale: 2.5,
    tint: 0xffc21a,
    placeholderColor: 0xe0a800,
  },
};

// Mystic Woods characters, per the pack's sprites/characters/README.txt:
// rows come in threes facing down, side (right) and up.
const CHARACTER_ROWS = {
  hero: { idle: 0, walk: 3, attack: 6, death: 9 },
  monster: { idle: 0, walk: 3, attack: 6, hurt: 9, death: 12 },
};

// A 16x16 tile placed on the arena's grid (the arena is 24 x 14 tiles).
export interface TilePlacement {
  col: number;
  row: number;
  frame: number;
}

// plains.png frames for dirt (each tile's own grass border is drawn in).
const DIRT = {
  top: 2, // dirt with a grass edge above
  middle: 8,
  bottom: 14, // dirt with a grass edge below
  footpathMiddle: 6, // a narrow vertical path
  footpathEnd: 12, // ...and its rounded bottom end
};

// fences.png frames (4 x 4): a horizontal run is 13 (post with a rail to the
// right), 14 (rails both sides) ... 15 (rail to the left).
const FENCE = { start: 13, middle: 14, end: 15 };

const ARENA_COLUMNS = 24;

// A 3-tile-wide road straight across the arena. Its ends are off-screen, so it
// never needs end pieces (the pack has none that join neatly).
function road(topRow: number): TilePlacement[] {
  const tiles: TilePlacement[] = [];
  for (let col = 0; col < ARENA_COLUMNS; col++) {
    tiles.push({ col, row: topRow, frame: DIRT.top });
    tiles.push({ col, row: topRow + 1, frame: DIRT.middle });
    tiles.push({ col, row: topRow + 2, frame: DIRT.bottom });
  }
  return tiles;
}

// A narrow path coming down from the top edge, stopping at lastRow.
function footpath(col: number, lastRow: number): TilePlacement[] {
  return Array.from({ length: lastRow + 1 }, (_, row) => ({
    col,
    row,
    frame: row === lastRow ? DIRT.footpathEnd : DIRT.footpathMiddle,
  }));
}

// A horizontal fence from firstCol to lastCol.
function fence(
  firstCol: number,
  lastCol: number,
  row: number,
): TilePlacement[] {
  return Array.from({ length: lastCol - firstCol + 1 }, (_, i) => ({
    col: firstCol + i,
    row,
    frame:
      i === 0
        ? FENCE.start
        : firstCol + i === lastCol
          ? FENCE.end
          : FENCE.middle,
  }));
}

export const THEME = {
  credit: "Art: Mystic Woods by Game Endeavor",
  basePath: "/assets/mystic-woods/",
  ground: {
    key: "grass",
    url: "sprites/tilesets/grass.png",
    tileSize: 16,
    frame: 0,
  },
  groundColor: 0x6aa84f,
  // Ground details on 16x16 tiles: grass tufts (same green as the grass, so
  // they blend in) and dirt patches (transparent around the edges).
  decor: {
    key: "decor",
    url: "sprites/tilesets/decor_16x16.png",
    tileSize: 16,
    grassTufts: [0, 1, 2, 3],
    dirtPatches: [16, 17, 18, 19],
    tuftCount: 45,
    patchCount: 6,
  },
  // Dirt road and footpath (plains.png) and fences (fences.png), on the grid.
  paths: {
    key: "plains",
    url: "sprites/tilesets/plains.png",
    tiles: [...road(6), ...footpath(5, 4)],
  },
  fences: {
    key: "fences",
    url: "sprites/tilesets/fences.png",
    tiles: [...fence(8, 13, 5), ...fence(16, 20, 9), ...fence(2, 6, 10)],
  },
  // Trees and rocks: the free pieces of objects.png (the rest of that sheet is
  // a "Premium Version!" placeholder). Each includes its own shadow.
  scenery: {
    objects: {
      key: "objects",
      url: "sprites/objects/objects.png",
      regions: {
        bigTree: { x: 0, y: 80, width: 48, height: 64 },
        tallTree: { x: 128, y: 96, width: 32, height: 48 },
        bush: { x: 96, y: 112, width: 32, height: 32 },
        stump: { x: 160, y: 112, width: 32, height: 32 },
        rock: { x: 0, y: 16, width: 16, height: 16 },
      } satisfies Record<string, ImageRegion>,
    },
    // Woods round the edges, the road through the middle left clear.
    layout: [
      { object: "bigTree", x: 16, y: 58 },
      { object: "tallTree", x: 58, y: 40 },
      { object: "bush", x: 98, y: 26 },
      { object: "rock", x: 150, y: 20 },
      { object: "rock", x: 120, y: 72 },
      { object: "bush", x: 282, y: 28 },
      { object: "tallTree", x: 324, y: 42 },
      { object: "bigTree", x: 368, y: 62 },
      { object: "stump", x: 300, y: 76 },
      { object: "bigTree", x: 22, y: 220 },
      { object: "bush", x: 150, y: 222 },
      { object: "stump", x: 196, y: 196 },
      { object: "rock", x: 250, y: 176 },
      { object: "rock", x: 236, y: 204 },
      { object: "bush", x: 300, y: 222 },
      { object: "bigTree", x: 360, y: 226 },
    ] satisfies SceneryItem[],
  },
  // Streak reward chest: 4 frames of it opening. The freeze chest is tinted
  // icy blue so students can tell the two apart.
  chest: {
    key: "chest",
    url: "sprites/objects/chest_01.png",
    frameSize: 16,
    openFrames: 4,
    freezeTint: 0x9fd3ff,
  },
  sheets: {
    hero: {
      key: "hero",
      url: "sprites/characters/player.png",
      frameWidth: 48,
      frameHeight: 48,
      columns: 6,
      offsetY: -8,
      animations: {
        idleDown: loop(CHARACTER_ROWS.hero.idle, 6, 6),
        idleSide: loop(CHARACTER_ROWS.hero.idle + 1, 6, 6),
        idleUp: loop(CHARACTER_ROWS.hero.idle + 2, 6, 6),
        walkDown: loop(CHARACTER_ROWS.hero.walk, 6, 10),
        walkSide: loop(CHARACTER_ROWS.hero.walk + 1, 6, 10),
        walkUp: loop(CHARACTER_ROWS.hero.walk + 2, 6, 10),
        attackDown: once(CHARACTER_ROWS.hero.attack, 4),
        attackSide: once(CHARACTER_ROWS.hero.attack + 1, 4),
        attackUp: once(CHARACTER_ROWS.hero.attack + 2, 4),
        death: once(CHARACTER_ROWS.hero.death, 3, 6),
      },
    },
    slime: {
      key: "slime",
      url: "sprites/characters/slime.png",
      frameWidth: 32,
      frameHeight: 32,
      columns: 7,
      offsetY: -2,
      animations: {
        walkDown: loop(CHARACTER_ROWS.monster.walk, 6, 10),
        walkSide: loop(CHARACTER_ROWS.monster.walk + 1, 6, 10),
        walkUp: loop(CHARACTER_ROWS.monster.walk + 2, 6, 10),
        attackDown: once(CHARACTER_ROWS.monster.attack, 7, 16),
        attackSide: once(CHARACTER_ROWS.monster.attack + 1, 7, 16),
        attackUp: once(CHARACTER_ROWS.monster.attack + 2, 7, 16),
        hurtDown: once(CHARACTER_ROWS.monster.hurt, 3),
        hurtSide: once(CHARACTER_ROWS.monster.hurt + 1, 3),
        hurtUp: once(CHARACTER_ROWS.monster.hurt + 2, 3),
        death: once(CHARACTER_ROWS.monster.death, 5),
      },
    },
  } satisfies Record<string, SpriteSheet>,
  monsters: MONSTER_LOOKS,
};
