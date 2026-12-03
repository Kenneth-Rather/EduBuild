// From scratch: what blocks walking in the arena (fences, trees, rocks, the
// lake), and how to get around it. Pure maths, no Phaser, so it's easy to test.
//
// Everything that moves is treated as a small circle at its feet. Obstacles
// are rectangles. A coarse grid of the arena is used to find a way around
// them: one search from a goal (the hero, or where the student tapped) tells
// every point which way is "downhill" toward it.

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const CELL = 8; // grid cell size, in arena pixels
const UNREACHABLE = -1;

export class ObstacleMap {
  readonly width: number;
  readonly height: number;
  private readonly edge: number;
  private readonly boxes: Box[];
  private readonly columns: number;
  private readonly rows: number;
  private readonly openCells = new Map<number, Uint8Array>(); // by radius

  constructor(width: number, height: number, edge: number, boxes: Box[]) {
    this.width = width;
    this.height = height;
    this.edge = edge;
    this.boxes = boxes;
    this.columns = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
  }

  // Would a circle of this radius at (x, y) overlap an obstacle or leave the arena?
  blocked(x: number, y: number, radius: number): boolean {
    if (
      x < this.edge ||
      y < this.edge ||
      x > this.width - this.edge ||
      y > this.height - this.edge
    )
      return true;
    return this.boxes.some(
      (b) =>
        x > b.left - radius &&
        x < b.right + radius &&
        y > b.top - radius &&
        y < b.bottom + radius,
    );
  }

  // Can a circle of this radius travel in a straight line from a to b?
  // (radius 0: can you see / strike from a to b, e.g. not through a fence.)
  clearPath(ax: number, ay: number, bx: number, by: number, radius: number) {
    return this.boxes.every(
      (b) =>
        !segmentHitsBox(ax, ay, bx, by, {
          left: b.left - radius,
          top: b.top - radius,
          right: b.right + radius,
          bottom: b.bottom + radius,
        }),
    );
  }

  // Move by (dx, dy), sliding along anything in the way instead of stopping.
  slide(x: number, y: number, dx: number, dy: number, radius: number) {
    if (!this.blocked(x + dx, y + dy, radius)) return { x: x + dx, y: y + dy };
    if (dx && !this.blocked(x + dx, y, radius)) return { x: x + dx, y };
    if (dy && !this.blocked(x, y + dy, radius)) return { x, y: y + dy };
    return { x, y };
  }

  // The furthest open point along a straight line, up to `distance` away
  // (for dashes and knock-backs, which shouldn't go through things).
  furthest(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    distance: number,
    radius: number,
  ) {
    let best = { x, y };
    for (let d = 2; d <= distance; d += 2) {
      const nx = x + dirX * d;
      const ny = y + dirY * d;
      if (this.blocked(nx, ny, radius)) break;
      best = { x: nx, y: ny };
    }
    return best;
  }

  // ---- Finding a way round ----

  // Distance (in grid steps) from every cell to the goal; -1 = can't get there.
  distancesTo(goalX: number, goalY: number, radius: number): Int16Array {
    const open = this.open(radius);
    const distances = new Int16Array(this.columns * this.rows).fill(
      UNREACHABLE,
    );
    const start = this.nearestOpenCell(this.cellOf(goalX, goalY), open);
    if (start === null) return distances;
    distances[start] = 0;
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i];
      for (const next of this.neighbours(cell, open, false)) {
        if (distances[next] !== UNREACHABLE) continue;
        distances[next] = distances[cell] + 1;
        queue.push(next);
      }
    }
    return distances;
  }

  // (x, y) itself if a circle of this radius fits there, otherwise the middle
  // of the closest grid cell where it does (e.g. for a tap on a tree).
  nearestOpen(x: number, y: number, radius: number) {
    if (!this.blocked(x, y, radius)) return { x, y };
    const cell = this.nearestOpenCell(this.cellOf(x, y), this.open(radius));
    if (cell === null) return null;
    return {
      x: ((cell % this.columns) + 0.5) * CELL,
      y: (Math.floor(cell / this.columns) + 0.5) * CELL,
    };
  }

  canReach(distances: Int16Array, x: number, y: number): boolean {
    return distances[this.cellOf(x, y)] !== UNREACHABLE;
  }

  // Which way to walk from (x, y) to get closer to the goal the distances
  // were made for (with the same radius), as a unit vector; null if there's
  // no way, or it's already in the goal's cell.
  downhill(
    distances: Int16Array,
    x: number,
    y: number,
    radius: number,
  ): [number, number] | null {
    const here = this.cellOf(x, y);
    let best = distances[here];
    if (best === 0) return null;
    let bestCell = -1;
    for (const next of this.neighbours(here, this.open(radius), true)) {
      const d = distances[next];
      if (d !== UNREACHABLE && (best === UNREACHABLE || d < best)) {
        best = d;
        bestCell = next;
      }
    }
    if (bestCell < 0) return null;
    const tx = ((bestCell % this.columns) + 0.5) * CELL;
    const ty = (Math.floor(bestCell / this.columns) + 0.5) * CELL;
    const length = Math.hypot(tx - x, ty - y) || 1;
    return [(tx - x) / length, (ty - y) / length];
  }

  // ---- Grid helpers ----

  private cellOf(x: number, y: number) {
    const col = Math.min(this.columns - 1, Math.max(0, Math.floor(x / CELL)));
    const row = Math.min(this.rows - 1, Math.max(0, Math.floor(y / CELL)));
    return row * this.columns + col;
  }

  // Which cells a circle of this radius can stand in the middle of.
  private open(radius: number): Uint8Array {
    let open = this.openCells.get(radius);
    if (!open) {
      open = new Uint8Array(this.columns * this.rows);
      for (let cell = 0; cell < open.length; cell++) {
        const x = ((cell % this.columns) + 0.5) * CELL;
        const y = (Math.floor(cell / this.columns) + 0.5) * CELL;
        open[cell] = this.blocked(x, y, radius) ? 0 : 1;
      }
      this.openCells.set(radius, open);
    }
    return open;
  }

  // Open neighbouring cells. Diagonals only when both sides are open too, so
  // nothing cuts the corner of an obstacle.
  private *neighbours(cell: number, open: Uint8Array, diagonals: boolean) {
    const col = cell % this.columns;
    const row = Math.floor(cell / this.columns);
    const at = (c: number, r: number) =>
      c >= 0 && r >= 0 && c < this.columns && r < this.rows
        ? r * this.columns + c
        : -1;
    const isOpen = (c: number, r: number) => {
      const i = at(c, r);
      return i >= 0 && open[i] === 1;
    };
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (isOpen(col + dc, row + dr)) yield at(col + dc, row + dr);
    }
    if (!diagonals) return;
    for (const [dc, dr] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      if (
        isOpen(col + dc, row + dr) &&
        isOpen(col + dc, row) &&
        isOpen(col, row + dr)
      )
        yield at(col + dc, row + dr);
    }
  }

  // The goal's own cell, or the closest open one (e.g. a tap on a tree).
  private nearestOpenCell(cell: number, open: Uint8Array): number | null {
    if (open[cell]) return cell;
    const col = cell % this.columns;
    const row = Math.floor(cell / this.columns);
    for (let ring = 1; ring < Math.max(this.columns, this.rows); ring++) {
      let best: number | null = null;
      let bestDistance = Infinity;
      for (let r = row - ring; r <= row + ring; r++) {
        for (let c = col - ring; c <= col + ring; c++) {
          if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
          const i = r * this.columns + c;
          const d = Math.hypot(c - col, r - row);
          if (open[i] && d < bestDistance) {
            best = i;
            bestDistance = d;
          }
        }
      }
      if (best !== null) return best;
    }
    return null;
  }
}

// Does the line from a to b pass through the box? (Slab method.)
function segmentHitsBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  box: Box,
): boolean {
  let tMin = 0;
  let tMax = 1;
  for (const [start, delta, low, high] of [
    [ax, bx - ax, box.left, box.right],
    [ay, by - ay, box.top, box.bottom],
  ]) {
    if (Math.abs(delta) < 1e-9) {
      if (start <= low || start >= high) return false;
      continue;
    }
    let t1 = (low - start) / delta;
    let t2 = (high - start) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin >= tMax) return false;
  }
  return true;
}
