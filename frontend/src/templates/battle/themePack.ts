// From scratch: which art Monster Battle uses and how its sprite sheets are laid out.
// Art: "Mystic Woods" by Game Endeavor. Works with the free version; the paid
// version adds the lake, berry trees, logs and other scenery marked `premium`
// below (the free sheets show a "Premium Version!" placeholder there).
// The files are NOT in git (the licence doesn't allow sharing them); see
// frontend/public/assets/README.md for how to install them.
// Later, AI-generated art for the teacher's theme can replace this object.
//
// Monsters are slimes and small skeletons, and the boss is a big skeleton. The free pack's skeleton is
// only a "Premium Version!" placeholder, so with it the boss is a golden slime.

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

// A piece of scenery cut out of objects.png.
export interface SceneryObject extends ImageRegion {
  // The part you can't walk through: a box centred on the object, `lift`
  // pixels up from the bottom of its picture (trees: the trunk, not the
  // leaves or shadow). No box = walk right over it (saplings, skulls).
  solid?: { width: number; height: number; lift: number };
  premium?: true; // only in the paid version of the pack
}

// A tree, rock etc. placed in the arena. (x, y) is where its base touches the
// ground, in arena pixels (the arena is 384 x 216).
export interface SceneryItem {
  object: SceneryName;
  x: number;
  y: number;
}

// How a monster kind looks: which sheet, how big, and what colour.
export interface MonsterLook {
  sheet: "slime" | "skeleton";
  scale: number;
  tint?: number; // recolour (keeps the shading); undefined = original colours
  placeholderColor: number; // used when the art isn't installed
  // How it looks with the free pack, if different (it has no skeleton).
  freeArt?: Omit<MonsterLook, "placeholderColor" | "freeArt">;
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
  // A small skeleton, about a slime's size.
  skeleton: {
    sheet: "skeleton",
    scale: 1,
    placeholderColor: 0xd9d4c7,
    freeArt: { sheet: "slime", scale: 1, tint: 0xb8b8b8 }, // a grey slime
  },
  skeletonKing: {
    sheet: "skeleton",
    scale: 1.75,
    placeholderColor: 0xe0a800,
    freeArt: { sheet: "slime", scale: 2.5, tint: 0xffc21a }, // a golden slime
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

// A straight horizontal fence on the grid, from firstCol to lastCol.
export interface FenceRun {
  firstCol: number;
  lastCol: number;
  row: number;
}

export function fenceTiles({
  firstCol,
  lastCol,
  row,
}: FenceRun): TilePlacement[] {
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

const SCENERY_OBJECTS = {
  // In the free pack too.
  bigTree: {
    x: 0,
    y: 80,
    width: 48,
    height: 64,
    solid: { width: 18, height: 7, lift: 6 },
  },
  tallTree: {
    x: 128,
    y: 96,
    width: 32,
    height: 48,
    solid: { width: 10, height: 5, lift: 2 },
  },
  bush: {
    x: 96,
    y: 112,
    width: 32,
    height: 32,
    solid: { width: 26, height: 7, lift: 1 },
  },
  stump: {
    x: 160,
    y: 112,
    width: 32,
    height: 32,
    solid: { width: 20, height: 6, lift: 7 },
  },
  rock: {
    x: 0,
    y: 16,
    width: 16,
    height: 16,
    solid: { width: 12, height: 6, lift: 1 },
  },
  // Paid pack only.
  berryTree: {
    x: 48,
    y: 80,
    width: 48,
    height: 64,
    solid: { width: 18, height: 7, lift: 6 },
    premium: true,
  },
  roundTree: {
    x: 0,
    y: 144,
    width: 48,
    height: 64,
    solid: { width: 14, height: 6, lift: 3 },
    premium: true,
  },
  roundBerryTree: {
    x: 48,
    y: 144,
    width: 48,
    height: 64,
    solid: { width: 14, height: 6, lift: 3 },
    premium: true,
  },
  bench: {
    x: 48,
    y: 16,
    width: 32,
    height: 16,
    solid: { width: 28, height: 5, lift: 1 },
    premium: true,
  },
  smallStump: {
    x: 160,
    y: 88,
    width: 32,
    height: 24,
    solid: { width: 14, height: 5, lift: 3 },
    premium: true,
  },
  mossyRock: {
    x: 16,
    y: 16,
    width: 16,
    height: 16,
    solid: { width: 12, height: 6, lift: 2 },
    premium: true,
  },
  mossyRock2: {
    x: 32,
    y: 16,
    width: 16,
    height: 16,
    solid: { width: 12, height: 6, lift: 1 },
    premium: true,
  },
  log: {
    x: 96,
    y: 96,
    width: 32,
    height: 16,
    solid: { width: 26, height: 5, lift: 2 },
    premium: true,
  },
  mossyLog: {
    x: 96,
    y: 80,
    width: 32,
    height: 16,
    solid: { width: 26, height: 5, lift: 2 },
    premium: true,
  },
  longLog: {
    x: 96,
    y: 144,
    width: 48,
    height: 16,
    solid: { width: 42, height: 5, lift: 2 },
    premium: true,
  },
  barrel: {
    x: 48,
    y: 0,
    width: 16,
    height: 16,
    solid: { width: 12, height: 5, lift: 2 },
    premium: true,
  },
  tub: {
    x: 16,
    y: 0,
    width: 16,
    height: 16,
    solid: { width: 12, height: 5, lift: 1 },
    premium: true,
  },
  sign: {
    x: 0,
    y: 0,
    width: 16,
    height: 16,
    solid: { width: 6, height: 3, lift: 3 },
    premium: true,
  },
  gravestone: {
    x: 96,
    y: 0,
    width: 16,
    height: 16,
    solid: { width: 12, height: 5, lift: 2 },
    premium: true,
  },
  skull: { x: 112, y: 0, width: 16, height: 16, premium: true },
  sapling: { x: 128, y: 80, width: 16, height: 16, premium: true },
} satisfies Record<string, SceneryObject>;
// (objects.png also has beds, tables and shelves for indoor scenes; unused.)

export type SceneryName = keyof typeof SCENERY_OBJECTS;

// The lake's tiles in water1.png ... water6.png (6 x 4 tiles of 16px; the six
// images are the frames of the ripple animation).
const WATER = {
  topLeft: 1,
  top: 2,
  topRight: 3,
  left: 7,
  middle: 8,
  right: 9,
  bottomLeft: 13,
  bottom: 14,
  bottomRight: 15,
  island: [4, 5, 10, 11], // a 2 x 2 grassy island: top left, top right, ...
};

// A rectangular lake on the grid, its edges and corners filled in.
function lakeTiles(lake: {
  col: number;
  row: number;
  columns: number;
  rows: number;
  island?: { col: number; row: number };
}): TilePlacement[] {
  const tiles: TilePlacement[] = [];
  const lastCol = lake.col + lake.columns - 1;
  const lastRow = lake.row + lake.rows - 1;
  for (let row = lake.row; row <= lastRow; row++) {
    for (let col = lake.col; col <= lastCol; col++) {
      const top = row === lake.row;
      const bottom = row === lastRow;
      const left = col === lake.col;
      const right = col === lastCol;
      let frame = WATER.middle;
      if (top)
        frame = left ? WATER.topLeft : right ? WATER.topRight : WATER.top;
      else if (bottom)
        frame = left
          ? WATER.bottomLeft
          : right
            ? WATER.bottomRight
            : WATER.bottom;
      else if (left) frame = WATER.left;
      else if (right) frame = WATER.right;
      const island = lake.island;
      if (
        island &&
        col - island.col >= 0 &&
        col - island.col < 2 &&
        row - island.row >= 0 &&
        row - island.row < 2
      ) {
        frame = WATER.island[(row - island.row) * 2 + (col - island.col)];
      }
      tiles.push({ col, row, frame });
    }
  }
  return tiles;
}

const LAKE = {
  col: 15,
  row: 1,
  columns: 6,
  rows: 4,
  island: { col: 18, row: 2 },
};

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
  // Fences block walking (see fenceBox in the arena).
  fences: {
    key: "fences",
    url: "sprites/tilesets/fences.png",
    runs: [
      { firstCol: 8, lastCol: 13, row: 5 },
      { firstCol: 16, lastCol: 20, row: 9 },
      { firstCol: 2, lastCol: 6, row: 10 },
    ] satisfies FenceRun[],
  },
  // A pond in the top right (paid pack only), rippling, with lily pads and a
  // rock. Nobody can walk into it.
  lake: {
    frames: [1, 2, 3, 4, 5, 6].map((n) => ({
      key: `water${n}`,
      url: `sprites/tilesets/water${n}.png`,
    })),
    frameRate: 4,
    ...LAKE,
    tiles: lakeTiles(LAKE),
    lilies: {
      key: "lilies",
      url: "sprites/tilesets/water_lillies.png",
      tiles: [
        { col: 16, row: 2, frame: 0 },
        { col: 19, row: 4, frame: 4 },
      ] satisfies TilePlacement[],
    },
    rock: {
      key: "waterRock",
      url: "sprites/objects/rock_in_water_01-sheet.png",
      frames: 6,
      col: 17,
      row: 3,
    },
  },
  // Trees, rocks, logs etc. from objects.png. Each includes its own shadow.
  scenery: {
    objects: {
      key: "objects",
      url: "sprites/objects/objects.png",
      regions: SCENERY_OBJECTS,
      // A spot that's empty in the paid sheet but covered by the free
      // sheet's "Premium Version!" placeholder: how the game tells them apart.
      premiumCheck: { x: 40, y: 56 },
    },
    // Woods round the edges, the road through the middle left clear.
    // Premium pieces are left out with the free pack.
    layout: [
      // Top left, by the footpath.
      { object: "bigTree", x: 16, y: 58 },
      { object: "tallTree", x: 58, y: 40 },
      { object: "bush", x: 114, y: 28 },
      { object: "sign", x: 104, y: 80 },
      { object: "bench", x: 52, y: 90 },
      { object: "rock", x: 150, y: 20 },
      { object: "mossyRock", x: 124, y: 74 },
      // Top middle, behind the fence.
      { object: "log", x: 160, y: 46 },
      { object: "berryTree", x: 200, y: 54 },
      { object: "sapling", x: 228, y: 28 },
      // Top right, round the lake.
      { object: "mossyRock2", x: 234, y: 88 },
      { object: "bigTree", x: 368, y: 62 },
      { object: "smallStump", x: 352, y: 90 },
      // Bottom left: a little farm corner by the fence.
      { object: "bigTree", x: 22, y: 220 },
      { object: "barrel", x: 124, y: 172 },
      { object: "tub", x: 140, y: 176 },
      { object: "longLog", x: 76, y: 204 },
      // Bottom middle.
      { object: "bush", x: 150, y: 222 },
      { object: "stump", x: 196, y: 196 },
      { object: "rock", x: 250, y: 176 },
      { object: "mossyRock", x: 236, y: 204 },
      // Bottom right: an old grave under the berry tree.
      { object: "sapling", x: 280, y: 190 },
      { object: "gravestone", x: 336, y: 190 },
      { object: "skull", x: 320, y: 198 },
      { object: "bush", x: 300, y: 222 },
      { object: "roundBerryTree", x: 362, y: 226 },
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
    // Paid pack only (the free one is a placeholder). 48x48 like the hero.
    skeleton: {
      key: "skeleton",
      url: "sprites/characters/skeleton.png",
      frameWidth: 48,
      frameHeight: 48,
      columns: 6,
      offsetY: -10,
      animations: {
        walkDown: loop(CHARACTER_ROWS.monster.walk, 6, 8),
        walkSide: loop(CHARACTER_ROWS.monster.walk + 1, 6, 8),
        walkUp: loop(CHARACTER_ROWS.monster.walk + 2, 6, 8),
        attackDown: once(CHARACTER_ROWS.monster.attack, 6, 14),
        attackSide: once(CHARACTER_ROWS.monster.attack + 1, 6, 14),
        attackUp: once(CHARACTER_ROWS.monster.attack + 2, 6, 14),
        hurtDown: once(CHARACTER_ROWS.monster.hurt, 3),
        hurtSide: once(CHARACTER_ROWS.monster.hurt + 1, 3),
        hurtUp: once(CHARACTER_ROWS.monster.hurt + 2, 3),
        death: once(CHARACTER_ROWS.monster.death, 5, 8),
      },
    },
  } satisfies Record<string, SpriteSheet>,
  monsters: MONSTER_LOOKS,
};
