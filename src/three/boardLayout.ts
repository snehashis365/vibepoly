export interface TileTransform {
  index: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  /** Y rotation in radians so the tile's colored header faces toward the center of the board. */
  rotY: number;
  side: 'bottom' | 'left' | 'top' | 'right' | 'corner';
  isCorner: boolean;
  /** Unit normal pointing from tile center toward the board interior. */
  inwardX: number;
  inwardZ: number;
  /** Tangent vector along the side (used for placing upgrades). */
  tangentX: number;
  tangentZ: number;
}

export const BOARD_SIZE = 22;
export const BOARD_TOP_Y = 0.56;
export const CORNER_SIZE = 3.0;
export const EDGE_COUNT = 9;
export const TILE_WIDTH = (BOARD_SIZE - CORNER_SIZE * 2) / EDGE_COUNT; // ~1.7778
export const TILE_DEPTH = CORNER_SIZE;

/** Computes exact world-space geometry for all 40 tiles around the square board (counter-clockwise from Payday at SE corner). */
export function computeBoardLayout(): TileTransform[] {
  const half = BOARD_SIZE / 2;
  const edgeSpan = BOARD_SIZE - CORNER_SIZE * 2;
  const startEdge = half - CORNER_SIZE - TILE_WIDTH / 2;
  const sideOffset = half - CORNER_SIZE / 2;

  const tiles: TileTransform[] = [];

  for (let i = 0; i < 40; i++) {
    if (i === 0) {
      // Payday — Bottom-Right (+X, +Z)
      tiles.push({
        index: i,
        x: sideOffset,
        z: sideOffset,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        rotY: 0,
        side: 'corner',
        isCorner: true,
        inwardX: -0.707,
        inwardZ: -0.707,
        tangentX: 0.707,
        tangentZ: -0.707,
      });
    } else if (i > 0 && i < 10) {
      // Bottom side (right -> left): spaces 1..9
      const k = i - 1;
      tiles.push({
        index: i,
        x: startEdge - k * TILE_WIDTH,
        z: sideOffset,
        width: TILE_WIDTH,
        depth: TILE_DEPTH,
        rotY: 0,
        side: 'bottom',
        isCorner: false,
        inwardX: 0,
        inwardZ: -1,
        tangentX: -1,
        tangentZ: 0,
      });
    } else if (i === 10) {
      // Tax Audit — Bottom-Left (-X, +Z)
      tiles.push({
        index: i,
        x: -sideOffset,
        z: sideOffset,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        rotY: 0,
        side: 'corner',
        isCorner: true,
        inwardX: 0.707,
        inwardZ: -0.707,
        tangentX: 0.707,
        tangentZ: 0.707,
      });
    } else if (i > 10 && i < 20) {
      // Left side (bottom -> top): spaces 11..19
      const k = i - 11;
      tiles.push({
        index: i,
        x: -sideOffset,
        z: startEdge - k * TILE_WIDTH,
        width: TILE_WIDTH,
        depth: TILE_DEPTH,
        rotY: -Math.PI / 2,
        side: 'left',
        isCorner: false,
        inwardX: 1,
        inwardZ: 0,
        tangentX: 0,
        tangentZ: -1,
      });
    } else if (i === 20) {
      // Cashback Lounge — Top-Left (-X, -Z)
      tiles.push({
        index: i,
        x: -sideOffset,
        z: -sideOffset,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        rotY: 0,
        side: 'corner',
        isCorner: true,
        inwardX: 0.707,
        inwardZ: 0.707,
        tangentX: -0.707,
        tangentZ: 0.707,
      });
    } else if (i > 20 && i < 30) {
      // Top side (left -> right): spaces 21..29
      const k = i - 21;
      tiles.push({
        index: i,
        x: -startEdge + k * TILE_WIDTH,
        z: -sideOffset,
        width: TILE_WIDTH,
        depth: TILE_DEPTH,
        rotY: Math.PI,
        side: 'top',
        isCorner: false,
        inwardX: 0,
        inwardZ: 1,
        tangentX: 1,
        tangentZ: 0,
      });
    } else if (i === 30) {
      // Under Audit — Top-Right (+X, -Z)
      tiles.push({
        index: i,
        x: sideOffset,
        z: -sideOffset,
        width: CORNER_SIZE,
        depth: CORNER_SIZE,
        rotY: 0,
        side: 'corner',
        isCorner: true,
        inwardX: -0.707,
        inwardZ: 0.707,
        tangentX: -0.707,
        tangentZ: -0.707,
      });
    } else {
      // Right side (top -> bottom): spaces 31..39
      const k = i - 31;
      tiles.push({
        index: i,
        x: sideOffset,
        z: -startEdge + k * TILE_WIDTH,
        width: TILE_WIDTH,
        depth: TILE_DEPTH,
        rotY: Math.PI / 2,
        side: 'right',
        isCorner: false,
        inwardX: -1,
        inwardZ: 0,
        tangentX: 0,
        tangentZ: 1,
      });
    }
  }

  void edgeSpan;
  return tiles;
}

export const BOARD_LAYOUT = computeBoardLayout();

/** Returns a deterministic non-overlapping slot on a tile so up to 8 tokens stand neatly side-by-side. */
export function getTokenSlotPosition(
  spaceIndex: number,
  slotIndex: number,
  totalOnSpace: number
): { x: number; z: number } {
  const tile = BOARD_LAYOUT[spaceIndex];
  if (totalOnSpace <= 1) {
    return {
      x: tile.x - tile.inwardX * (tile.isCorner ? 0.1 : 0.25),
      z: tile.z - tile.inwardZ * (tile.isCorner ? 0.1 : 0.25),
    };
  }
  const cols = totalOnSpace <= 4 ? 2 : 3;
  const rows = Math.ceil(totalOnSpace / cols);
  const col = slotIndex % cols;
  const row = Math.floor(slotIndex / cols);

  const spreadTangent = tile.isCorner ? 1.04 : 0.56;
  const spreadInward = tile.isCorner ? 1.04 : 0.62;
  const tOff = (col - (cols - 1) / 2) * spreadTangent;
  const iOff = (row - (rows - 1) / 2) * spreadInward - (tile.isCorner ? 0 : 0.25);

  return {
    x: tile.x + tile.tangentX * tOff + tile.inwardX * iOff,
    z: tile.z + tile.tangentZ * tOff + tile.inwardZ * iOff,
  };
}

export interface DiceLandingSpots {
  die1: { x: number; z: number; yaw: number };
  die2: { x: number; z: number; yaw: number };
  center: { x: number; z: number };
  throwOffset: { x: number; z: number };
}

/**
 * Computes deterministic, non-overlapping dice landing coordinates spread across the
 * entire open center felt (seeded from animSeed so all P2P clients see identical landings).
 */
export function computeDiceLandingSpots(animSeed: number): DiceLandingSpots {
  let s = (Math.floor(animSeed) ^ 0x9e3779b9) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Center felt interior spans [-8, +8]; clamp centers inside [-5.4, +5.4] so dice + shadows never touch tiles
  const minBound = -5.4;
  const maxBound = 5.4;
  const clamp = (v: number) => Math.max(minBound, Math.min(maxBound, v));

  // Bias gently away from dead-center banner overlap while covering all 4 quadrants
  const cx = (rand() * 2 - 1) * 4.3;
  const cz = (rand() * 2 - 1) * 4.3;
  const angle = rand() * Math.PI * 2;
  const sep = 1.8 + rand() * 0.9; // always wider than die diagonal (~1.53)
  const dx = Math.cos(angle) * (sep / 2);
  const dz = Math.sin(angle) * (sep / 2);

  let x1 = clamp(cx - dx);
  let z1 = clamp(cz - dz);
  let x2 = clamp(cx + dx);
  let z2 = clamp(cz + dz);

  // Guarantee minimum separation even if both dice hit a wall clamp
  const dist = Math.hypot(x2 - x1, z2 - z1);
  if (dist < 1.7) {
    const ux = dist > 0.01 ? (x2 - x1) / dist : 1;
    const uz = dist > 0.01 ? (z2 - z1) / dist : 0;
    const midX = (x1 + x2) / 2;
    const midZ = (z1 + z2) / 2;
    x1 = clamp(midX - ux * 0.95);
    z1 = clamp(midZ - uz * 0.95);
    x2 = clamp(midX + ux * 0.95);
    z2 = clamp(midZ + uz * 0.95);
    if (Math.hypot(x2 - x1, z2 - z1) < 1.7) {
      x1 = clamp(midX - (midX > 0 ? 1.85 : 0));
      x2 = clamp(x1 + 1.85);
    }
  }

  // Incoming throw offset from the opposite side so the roll sweeps across the center felt
  const throwAngle = angle + Math.PI * (0.45 + rand() * 0.35);
  const throwDist = 1.8 + rand() * 1.4;

  return {
    die1: { x: x1, z: z1, yaw: (rand() - 0.5) * 1.3 },
    die2: { x: x2, z: z2, yaw: (rand() - 0.5) * 1.3 },
    center: { x: (x1 + x2) / 2, z: (z1 + z2) / 2 },
    throwOffset: {
      x: Math.cos(throwAngle) * throwDist,
      z: Math.sin(throwAngle) * throwDist,
    },
  };
}
