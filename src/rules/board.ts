// Board definition for After Hours Arcade.
// Ported from the Boardflight playtest build (rulesVersion 0.1).
//
// The board is a 10 x 7 grid. Only the outer ring and the middle hallway (row 3) can be
// walked on. Cabinets sit in the dark areas between hallways and are 2 squares tall.
//
//   x: 0 1 2 3 4 5 6 7 8 9
//   y=0  . . . . . . . . . .      <- top hallway (backs of the top cabinets)
//   y=1  . C . C . C . C . .      <- top cabinets (rows 1-2)
//   y=2  . C . C . C . C . .
//   y=3  E . . . . . . . . .      <- middle hallway (fronts of top cabinets, backs of bottom ones)
//   y=4  . . C . C . C . C .      <- bottom cabinets (rows 4-5)
//   y=5  . . C . C . C . C .
//   y=6  . . . . . . . . . .      <- bottom hallway (fronts of the bottom cabinets)
//
// E = Arcade Entrance. Change machines sit in the four corners (2 are active each game).

export type Direction = "N" | "E" | "S" | "W";

export const DIRECTIONS: Record<Direction, [number, number]> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};

export interface Cell {
  x: number;
  y: number;
}

export type Tier = "Cheap" | "Standard" | "Premium";

export interface CabinetStats {
  tier: Tier;
  /** Tokens it costs to play */
  cost: number;
  /** Number of six-sided dice rolled when playing */
  dice: number;
  /** Base "house" high score; a d6 is added at setup and after each repair */
  house: number;
  /** End-of-game points for holding this cabinet's high score */
  points: number;
}

export interface CabinetSpot extends Cell {
  /** Which way the cabinet's screen faces */
  front: Direction;
  /** Height in squares */
  height: number;
}

export interface CabinetDef extends CabinetSpot, CabinetStats {
  name: string;
  /** Art file name in assets/arcade-machines (without extension) */
  art: string;
}

export const COLUMNS = 10;
export const ROWS = 7;
export const MIDDLE_ROW = 3;
export const ENTRANCE: Cell = { x: 0, y: 3 };
export const GUARD_FINAL_SPACE = 16;

/** The 8 cabinets as printed. Positions and stats are shuffled separately at game start. */
export const CABINETS: CabinetDef[] = [
  { name: "Abyss Patrol", art: "abyss_patrol", tier: "Cheap", x: 1, y: 1, front: "S", cost: 1, dice: 2, house: 2, points: 1, height: 2 },
  { name: "Neon Pinball", art: "neon_pinball", tier: "Cheap", x: 3, y: 1, front: "S", cost: 1, dice: 2, house: 2, points: 1, height: 2 },
  { name: "Pizza Pilot", art: "pizza_pilot", tier: "Cheap", x: 5, y: 1, front: "S", cost: 1, dice: 2, house: 2, points: 1, height: 2 },
  { name: "Treasure Quest", art: "treasure_quest", tier: "Cheap", x: 7, y: 1, front: "S", cost: 1, dice: 2, house: 2, points: 1, height: 2 },
  { name: "Galaxy Blaster", art: "galaxy_blaster", tier: "Standard", x: 2, y: 4, front: "S", cost: 2, dice: 3, house: 6, points: 2, height: 2 },
  { name: "Dino Rampage", art: "dino_rampage", tier: "Standard", x: 4, y: 4, front: "S", cost: 2, dice: 3, house: 6, points: 2, height: 2 },
  { name: "Midnight Drift", art: "midnight_drift", tier: "Standard", x: 6, y: 4, front: "S", cost: 2, dice: 3, house: 6, points: 2, height: 2 },
  { name: "Ghost Haunt", art: "ghost_haunt", tier: "Premium", x: 8, y: 4, front: "S", cost: 3, dice: 4, house: 9, points: 3, height: 2 },
];

/** All four corners; two are picked at random each game. */
export const CHANGE_MACHINE_SPOTS: Cell[] = [
  { x: 0, y: 0 },
  { x: 9, y: 0 },
  { x: 0, y: 6 },
  { x: 9, y: 6 },
];

export const CHANGE_MACHINE_TOKENS = 3;
export const REPAIR_COST = 1;
/** Broken cabinets needed for the guard to hurry (move an extra space) */
export const NOISE_THRESHOLD = 2;

/** True if a square can be walked on. */
export function isWalkable(x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= COLUMNS || y >= ROWS) return false;
  return x === 0 || x === COLUMNS - 1 || y === 0 || y === MIDDLE_ROW || y === ROWS - 1;
}
