// After Hours Arcade rules engine.
//
// Ported from the Boardflight playtest build (rulesVersion 0.1) and cleaned up.
// IMPORTANT: this file must stay "pure" - no Phaser, no DOM, no window, no Math.random.
// That way the exact same code can run in the browser now and inside a Cloudflare
// Durable Object (the online game room) later. Randomness comes from the Rng passed in.
//
// The whole game lives in `state`, a plain JSON-friendly object, so it can be saved,
// sent over the network, and restored with Game.fromJSON().

import {
  CABINETS,
  CHANGE_MACHINE_SPOTS,
  CHANGE_MACHINE_TOKENS,
  DIRECTIONS,
  ENTRANCE,
  GUARD_FINAL_SPACE,
  NOISE_THRESHOLD,
  REPAIR_COST,
  isWalkable,
  type CabinetDef,
  type Cell,
  type Direction,
} from "./board";

// ---------- Randomness ----------

export interface Rng {
  /** Whole number from 0 to n-1 */
  int(n: number): number;
}

/** Fair random numbers using the browser/worker crypto API (no modulo bias). */
export const cryptoRng: Rng = {
  int(n: number): number {
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    const buf = new Uint32Array(1);
    do crypto.getRandomValues(buf);
    while (buf[0] >= limit);
    return buf[0] % n;
  },
};

/** Repeatable random numbers for tests: same seed = same game. */
export function seededRng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  return {
    int(n: number) {
      // mulberry32
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      const r = ((t ^ (t >>> 14)) >>> 0) / 0x1_0000_0000;
      return Math.floor(r * n);
    },
  };
}

const d = (rng: Rng, sides: number) => rng.int(sides) + 1;

function shuffle<T>(rng: Rng, list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ---------- State types ----------

export type Phase =
  | "setupRoll" // a player rolls a d4 for starting tokens (or to break a first-player tie)
  | "setupResult" // showing that roll; press continue
  | "setupFirst" // announcing who goes first
  | "enter" // player must step onto the Arcade Entrance
  | "roll" // roll the movement die (or act from where you stand)
  | "move" // pick a highlighted square
  | "moveConfirm" // destination picked; end turn there or act from there
  | "face" // choose which cabinet to face
  | "action" // choose play / pull the plug / call attendant
  | "rollPlay" // paid to play; roll the cabinet's dice
  | "confirm" // "are you sure?" for unplug, repair, end move, etc.
  | "result" // show what happened; press confirm to end turn
  | "repairOffer" // cabinet fixed; may now play it or end turn
  | "handoff" // pass the device to the next player
  | "end"; // game over

export type ActionKind = "play" | "repair" | "unplug";
/** What the last result was, so the screen can show the right popup (and play the right sound). */
export type Outcome = "" | "tokens" | "highScore" | "noBeat" | "unplug" | "noise" | "repair";
export type PendingAction = "" | "change" | "unplug" | "repair" | "pass" | "endMove" | "endRepair";

export interface PlayerState extends Cell {
  name: string; // "Player 1"
  initials: string; // "ART"
  facing: Direction;
  tokens: number;
  entered: boolean;
}

export interface CabinetState extends CabinetDef {
  /** Current high score (null while broken) */
  score: number | null;
  /** Index of the player holding the high score; null = the house holds it */
  owner: number | null;
  broken: boolean;
  houseRoll: number;
  houseInitials: string;
  plays: number;
  beats: number;
}

export interface GameState {
  rulesVersion: string;
  players: PlayerState[];
  cabinets: CabinetState[];
  changeMachines: Cell[];
  phase: Phase;
  current: number;
  round: number;
  /** Guard position on the patrol track, 1..16 */
  guard: number;
  dice: number[];
  moveOrigin: Cell;
  moveLimit: number;
  destination: Cell | null;
  selectedCabinet: number;
  pendingAction: PendingAction;
  message: string;
  outcome: Outcome;
  /** True if the guard hurried at the end of the last round */
  lastNoise: boolean;
  turnsThisRound: number;
  setupCandidates: number[];
  setupResults: number[];
  setupIndex: number;
  setupTie: boolean;
  setupNotice: string;
  winners: number[];
  log: string[];
  stats: { unplugs: number; attendantCalls: number; noiseRounds: number; startedAt: number };
}

export interface AvailableAction {
  direction: Direction;
  kind: ActionKind;
  cabinet: number;
}

export interface Target {
  kind: "front" | "back" | "none";
  cabinet: number;
}

// ---------- The game ----------

export class Game {
  state: GameState;
  private rng: Rng;

  constructor(playerCount: number, initials: string[] = [], rng: Rng = cryptoRng, now = Date.now()) {
    if (playerCount < 2 || playerCount > 4) throw new Error("After Hours Arcade is for 2-4 players");
    this.rng = rng;

    // Cabinet art/names stay put in the list, but where each one stands and how
    // expensive/valuable it is are both shuffled, so every game's arcade is different.
    const spots = shuffle(rng, CABINETS.map(({ x, y, front, height }) => ({ x, y, front, height })));
    const stats = shuffle(rng, CABINETS.map(({ tier, cost, dice, house, points }) => ({ tier, cost, dice, house, points })));
    const houseInitials = shuffle(rng, ["AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG", "HHH"]);

    const cabinets: CabinetState[] = CABINETS.map((c, i) => {
      const houseRoll = d(rng, 6);
      const house = stats[i].house + houseRoll;
      return {
        ...c,
        ...spots[i],
        ...stats[i],
        house,
        houseRoll,
        score: house,
        owner: null,
        broken: false,
        houseInitials: houseInitials[i],
        plays: 0,
        beats: 0,
      };
    });

    this.state = {
      rulesVersion: "0.1",
      players: Array.from({ length: playerCount }, (_, i) => ({
        name: `Player ${i + 1}`,
        initials: initials[i] || "AAA",
        ...ENTRANCE,
        facing: "N" as Direction,
        tokens: 0,
        entered: false,
      })),
      cabinets,
      changeMachines: shuffle(rng, CHANGE_MACHINE_SPOTS.slice()).slice(0, 2),
      phase: "setupRoll",
      current: 0,
      round: 1,
      guard: 1,
      dice: [],
      moveOrigin: { ...ENTRANCE },
      moveLimit: 0,
      destination: null,
      selectedCabinet: -1,
      pendingAction: "",
      message: "",
      outcome: "",
      lastNoise: false,
      turnsThisRound: 0,
      setupCandidates: Array.from({ length: playerCount }, (_, i) => i),
      setupResults: [],
      setupIndex: 0,
      setupTie: false,
      setupNotice: "",
      winners: [],
      log: [],
      stats: { unplugs: 0, attendantCalls: 0, noiseRounds: 0, startedAt: now },
    };

    for (const c of cabinets) {
      this.add(`${c.name}: ${c.houseInitials} house score ${c.house - c.houseRoll} + ${c.houseRoll} = ${c.house}.`);
    }
  }

  /** Rebuild a game from saved state (e.g. from storage or the network). */
  static fromJSON(state: GameState, rng: Rng = cryptoRng): Game {
    const g = Object.create(Game.prototype) as Game;
    g.state = structuredClone(state);
    g.rng = rng;
    return g;
  }

  toJSON(): GameState {
    return this.state;
  }

  get player(): PlayerState {
    return this.state.players[this.state.current];
  }

  private add(text: string) {
    this.state.log.push(`Round ${this.state.round} - ${text}`);
  }

  // ----- Setup: starting tokens and first player -----

  /** Roll a d4: starting tokens = roll + 2. Lowest roll goes first (ties re-roll). */
  rollSetup() {
    const s = this.state;
    if (s.phase !== "setupRoll") return;
    const roll = d(this.rng, 4);
    s.dice = [roll];
    s.setupResults.push(roll);
    if (!s.setupTie) this.player.tokens = 2 + roll;
    s.setupNotice = s.setupTie ? `${this.player.name} rolled ${roll}.` : `${this.player.name}: ${this.player.tokens} tokens`;
    this.add(
      s.setupTie
        ? `${this.player.name} rolled ${roll} to break the first-player tie.`
        : `${this.player.name} rolled ${roll} and starts with ${this.player.tokens} tokens.`,
    );
    s.phase = "setupResult";
  }

  nextSetup() {
    const s = this.state;
    if (s.phase !== "setupResult") return;
    s.setupIndex++;
    if (s.setupIndex < s.setupCandidates.length) {
      s.current = s.setupCandidates[s.setupIndex];
      s.phase = "setupRoll";
      return;
    }
    const lowest = Math.min(...s.setupResults);
    s.setupCandidates = s.setupCandidates.filter((_, i) => s.setupResults[i] === lowest);
    s.setupResults = [];
    s.setupIndex = 0;
    s.current = s.setupCandidates[0];
    if (s.setupCandidates.length > 1) {
      s.setupTie = true;
      s.phase = "setupRoll";
      this.add("Tie for first player; tied players roll again.");
    } else {
      s.setupNotice = `${this.player.name} goes first!`;
      this.add(`${this.player.name} goes first; turns continue clockwise.`);
      s.phase = "setupFirst";
    }
  }

  continueAfterSetup() {
    if (this.state.phase !== "setupFirst") return;
    this.state.dice = [];
    this.state.phase = "enter";
  }

  // ----- Entering and moving -----

  canEnter(): boolean {
    return this.state.phase === "enter" && !this.occupied(ENTRANCE.x, ENTRANCE.y);
  }

  enterArcade() {
    if (!this.canEnter()) return;
    Object.assign(this.player, ENTRANCE, { entered: true });
    this.add(`${this.player.name} entered the arcade.`);
    this.state.phase = "roll";
  }

  /** Roll 1 die and move up to that many squares. */
  rollMove() {
    const s = this.state;
    if (s.phase !== "roll") return;
    s.dice = [d(this.rng, 6)];
    s.moveLimit = s.dice[0];
    this.add(`${this.player.name} rolled ${s.moveLimit} for movement.`);
    s.moveOrigin = { x: this.player.x, y: this.player.y };
    s.destination = null;
    s.phase = "move";
  }

  /** Another entered player is standing here. */
  occupied(x: number, y: number): boolean {
    return this.state.players.some((p, i) => i !== this.state.current && p.entered && p.x === x && p.y === y);
  }

  /** Squares the current player may finish on this move (you can pass through other players). */
  reachable(): Cell[] {
    const s = this.state;
    const queue = [{ ...s.moveOrigin, dist: 0 }];
    const seen = new Set([`${s.moveOrigin.x},${s.moveOrigin.y}`]);
    const result: Cell[] = [];
    // In round 1, players can't stay on the entrance while others still need to come in.
    const mustLeaveEntrance = s.round === 1 && s.players.some((p) => !p.entered);
    while (queue.length) {
      const c = queue.shift()!;
      if (!this.occupied(c.x, c.y) && !(c.dist === 0 && mustLeaveEntrance)) result.push({ x: c.x, y: c.y });
      if (c.dist === s.moveLimit) continue;
      for (const [dx, dy] of Object.values(DIRECTIONS)) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        const key = `${nx},${ny}`;
        if (!seen.has(key) && isWalkable(nx, ny)) {
          seen.add(key);
          queue.push({ x: nx, y: ny, dist: c.dist + 1 });
        }
      }
    }
    return result;
  }

  /** Pick a destination square (it is not final until finishMove/endMove/moveAndAct). */
  move(x: number, y: number) {
    const s = this.state;
    if (s.phase !== "move" || !this.reachable().some((c) => c.x === x && c.y === y)) return;
    s.destination = { x, y };
    s.phase = "moveConfirm";
  }

  cancelMove() {
    const s = this.state;
    if (s.phase !== "move" && s.phase !== "moveConfirm") return;
    s.destination = null;
    s.message = "";
    s.phase = "move";
  }

  /** Lock in the destination. Landing on (not starting on) a change machine gives 3 tokens. */
  finishMove(wantsToAct = false) {
    const s = this.state;
    if (s.phase !== "moveConfirm" || !s.destination) return;
    const moved = s.destination.x !== this.player.x || s.destination.y !== this.player.y;
    Object.assign(this.player, s.destination);
    this.add(`${this.player.name} moved to (${this.player.x + 1}, ${this.player.y + 1}).`);
    s.message = "";
    s.outcome = "";
    if (moved && s.changeMachines.some((c) => c.x === this.player.x && c.y === this.player.y)) {
      this.player.tokens += CHANGE_MACHINE_TOKENS;
      s.dice = [];
      s.message = "You Received 3 Tokens!";
      s.outcome = "tokens";
      this.add(`${this.player.name} landed on a change machine and gained ${CHANGE_MACHINE_TOKENS} tokens.`);
    }
    s.destination = null;
    if (wantsToAct && this.cabinetDirections().length) s.phase = "face";
    else if (s.message) s.phase = "result";
    else this.endTurn();
  }

  /** "End turn" on the chosen square (asks for confirmation first). */
  endMove() {
    this.confirm("endMove");
  }

  /** Move to the chosen square and immediately act on a cabinet from there. */
  moveAndAct(direction: Direction, kind: ActionKind) {
    if (this.state.phase !== "moveConfirm") return;
    this.finishMove(true);
    this.startAction(direction, kind);
  }

  /** Act on a cabinet from where you already stand (instead of moving). */
  actHere(direction: Direction, kind: ActionKind) {
    const s = this.state;
    if (s.phase !== "roll" && s.phase !== "move") return;
    s.dice = [];
    s.destination = null;
    this.startAction(direction, kind);
  }

  /** Choose an action while facing/choosing (e.g. after cancelling an "are you sure?"). */
  chooseAction(direction: Direction, kind: ActionKind) {
    const s = this.state;
    if (s.phase !== "face" && s.phase !== "action") return;
    if (!this.currentActions().some((a) => a.direction === direction && a.kind === kind)) return;
    this.startAction(direction, kind);
  }

  private startAction(direction: Direction, kind: ActionKind) {
    this.face(direction);
    if (this.state.phase !== "action") return;
    const t = this.target();
    if (kind === "play") this.choosePlay(t.cabinet);
    else this.confirm(kind, t.cabinet);
  }

  // ----- Facing and cabinet actions -----

  /** Directions from the current square that point at a cabinet's front or back. */
  cabinetDirections(): Direction[] {
    return (Object.keys(DIRECTIONS) as Direction[]).filter((dir) => {
      const k = this.target(dir).kind;
      return k === "front" || k === "back";
    });
  }

  /** What the player would be facing in a given direction. */
  target(direction: Direction = this.player.facing): Target {
    const [dx, dy] = DIRECTIONS[direction];
    const px = this.player.x;
    const py = this.player.y;
    const tx = px + dx;
    const ty = py + dy;
    const idx = this.state.cabinets.findIndex((c) => c.x === tx && ty >= c.y && ty < c.y + c.height);
    if (idx < 0) return { kind: "none", cabinet: -1 };
    const c = this.state.cabinets[idx];
    const [fx, fy] = DIRECTIONS[c.front];
    if (px === c.x + fx && py === (fy > 0 ? c.y + c.height : c.y + fy)) return { kind: "front", cabinet: idx };
    if (px === c.x - fx && py === (fy < 0 ? c.y + c.height : c.y - fy)) return { kind: "back", cabinet: idx };
    return { kind: "none", cabinet: idx };
  }

  /** Every legal cabinet action from the current square. */
  currentActions(): AvailableAction[] {
    const out: AvailableAction[] = [];
    for (const direction of this.cabinetDirections()) {
      const t = this.target(direction);
      const c = this.state.cabinets[t.cabinet];
      if (t.kind === "front" && !c.broken && this.player.tokens >= c.cost) out.push({ direction, kind: "play", cabinet: t.cabinet });
      if (t.kind === "front" && c.broken && this.player.tokens >= REPAIR_COST) out.push({ direction, kind: "repair", cabinet: t.cabinet });
      if (t.kind === "back" && !c.broken) out.push({ direction, kind: "unplug", cabinet: t.cabinet });
    }
    return out;
  }

  /** Actions that would be available from the chosen (not yet confirmed) destination. */
  destinationActions(): AvailableAction[] {
    const s = this.state;
    if (!s.destination) return [];
    const saved = { x: this.player.x, y: this.player.y };
    Object.assign(this.player, s.destination);
    const actions = this.currentActions();
    Object.assign(this.player, saved);
    return actions;
  }

  face(direction: Direction) {
    const s = this.state;
    this.player.facing = direction;
    this.add(`${this.player.name} faced ${direction}.`);
    const t = this.target();
    const c = s.cabinets[t.cabinet];
    const nothingToDo =
      !c ||
      t.kind === "none" ||
      (t.kind === "front" && ((!c.broken && this.player.tokens < c.cost) || (c.broken && this.player.tokens < REPAIR_COST))) ||
      (t.kind === "back" && c.broken);
    if (nothingToDo) this.endTurn();
    else s.phase = "action";
  }

  choosePlay(cabinet: number) {
    this.state.selectedCabinet = cabinet;
    this.state.phase = "rollPlay";
  }

  /** Pay the cost and roll the cabinet's dice. Beat the high score to take it. */
  play() {
    const s = this.state;
    if (s.phase !== "rollPlay") return;
    const c = s.cabinets[s.selectedCabinet];
    const p = this.player;
    if (c.broken || p.tokens < c.cost) return;
    p.tokens -= c.cost;
    c.plays++;
    s.dice = Array.from({ length: c.dice }, () => d(this.rng, 6));
    const total = s.dice.reduce((a, b) => a + b, 0);
    const previous = c.owner;
    const beat = c.score !== null && total > c.score;
    let outcome = "did not beat the high score";
    if (beat) {
      c.score = total;
      c.owner = s.current;
      c.beats++;
      outcome = previous === null ? "took the high score from the house" : `took the high score from ${s.players[previous].name}`;
    }
    this.add(`${p.name} played ${c.name}, rolled ${s.dice.join("+")} = ${total}, and ${outcome}.`);
    s.message = beat ? `NEW HIGH SCORE! ${total}` : `YOUR ROLL: ${total} - ${c.score} HOLDS.`;
    s.outcome = beat ? "highScore" : "noBeat";
    s.phase = "result";
  }

  /** Ask "are you sure?" before an action. */
  confirm(action: PendingAction, cabinet = -1) {
    this.state.pendingAction = action;
    this.state.selectedCabinet = cabinet === -1 ? this.state.selectedCabinet : cabinet;
    this.state.phase = "confirm";
  }

  resolveConfirm() {
    const s = this.state;
    if (s.phase !== "confirm") return;
    switch (s.pendingAction) {
      case "change":
        return this.change();
      case "unplug":
        return this.unplug(s.selectedCabinet);
      case "repair":
        return this.repair(s.selectedCabinet);
      case "pass":
        this.add(`${this.player.name} passed.`);
        return this.endTurn();
      case "endMove":
        s.phase = "moveConfirm";
        return this.finishMove();
      case "endRepair":
        return this.endTurn();
    }
  }

  cancelConfirm() {
    const s = this.state;
    if (s.phase !== "confirm") return;
    s.phase = s.pendingAction === "endMove" ? "moveConfirm" : s.pendingAction === "endRepair" ? "repairOffer" : "action";
  }

  /** Take 3 tokens from a change machine. */
  change() {
    this.state.dice = [];
    this.player.tokens += CHANGE_MACHINE_TOKENS;
    this.add(`${this.player.name} took ${CHANGE_MACHINE_TOKENS} tokens from the change machine.`);
    this.state.message = "You Received 3 Tokens!";
    this.state.outcome = "tokens";
    this.state.phase = "result";
  }

  /** Pull the plug from behind a cabinet: wipes its score; broken until fixed. */
  unplug(cabinet: number) {
    const s = this.state;
    s.dice = [];
    const c = s.cabinets[cabinet];
    c.broken = true;
    c.score = null;
    c.owner = null;
    s.stats.unplugs++;
    this.add(`${this.player.name} unplugged ${c.name}.`);
    const noisy = this.brokenCount() >= NOISE_THRESHOLD;
    s.message = noisy ? "Something's Wrong!\nThe Guard Speeds Up!" : "OUT OF ORDER";
    s.outcome = noisy ? "noise" : "unplug";
    s.phase = "result";
  }

  /** Call the attendant: pay 1 token, the cabinet gets a fresh house score. */
  repair(cabinet: number) {
    const s = this.state;
    const c = s.cabinets[cabinet];
    if (this.player.tokens < REPAIR_COST || !c.broken) return;
    this.player.tokens -= REPAIR_COST;
    c.broken = false;
    c.house -= c.houseRoll;
    c.houseRoll = d(this.rng, 6);
    c.house += c.houseRoll;
    c.score = c.house;
    c.owner = null;
    s.dice = [c.houseRoll];
    s.stats.attendantCalls++;
    s.selectedCabinet = cabinet;
    this.add(`${this.player.name} called the attendant for ${c.name}; new house score ${c.house}.`);
    s.message = `RESET! NEW HOUSE SCORE: ${c.house}`;
    s.outcome = "repair";
    s.phase = "repairOffer";
  }

  /** After a repair, play the machine (if you can afford it). */
  playAfterRepair() {
    const s = this.state;
    if (s.phase !== "repairOffer") return;
    if (this.player.tokens >= s.cabinets[s.selectedCabinet].cost) this.choosePlay(s.selectedCabinet);
  }

  /** After a repair, end your turn (asks for confirmation). */
  endAfterRepair() {
    if (this.state.phase === "repairOffer") this.confirm("endRepair");
  }

  /** Dismiss the result message and end the turn. */
  confirmResult() {
    if (this.state.phase === "result") this.endTurn();
  }

  /** The next player has the device / is ready. */
  confirmHandoff() {
    if (this.state.phase !== "handoff") return;
    this.state.phase = this.player.entered ? "roll" : "enter";
  }

  // ----- Rounds, guard, and scoring -----

  brokenCount(): number {
    return this.state.cabinets.filter((c) => c.broken).length;
  }

  endTurn() {
    const s = this.state;
    s.message = "";
    s.outcome = "";
    s.current = (s.current + 1) % s.players.length;
    s.turnsThisRound++;
    if (s.turnsThisRound < s.players.length) {
      s.phase = "handoff";
      return;
    }
    // End of round: the guard moves 1 space, or 2 if 2+ cabinets are broken ("noise").
    s.turnsThisRound = 0;
    const noise = this.brokenCount() >= NOISE_THRESHOLD;
    const wasAtArcade = s.guard === GUARD_FINAL_SPACE;
    s.guard = Math.min(GUARD_FINAL_SPACE, s.guard + 1 + (noise ? 1 : 0));
    s.lastNoise = noise;
    if (noise) s.stats.noiseRounds++;
    this.add(`Guard advanced to ${s.guard}${noise ? " - NOISE!" : ""}.`);
    if (wasAtArcade || (noise && s.guard === GUARD_FINAL_SPACE)) {
      this.finish();
      return;
    }
    s.round++;
    s.phase = this.player.entered ? "roll" : "enter";
  }

  /** Points for cabinets a player holds (broken cabinets score nothing). */
  points(playerIndex: number): number {
    return this.state.cabinets
      .filter((c) => c.owner === playerIndex && !c.broken)
      .reduce((sum, c) => sum + c.points, 0);
  }

  /** Highest single score a player holds (final tiebreaker). */
  highest(playerIndex: number): number {
    return Math.max(0, ...this.state.cabinets.filter((c) => c.owner === playerIndex && !c.broken).map((c) => c.score ?? 0));
  }

  /** Game over: most points, then most tokens left, then highest single score. */
  finish() {
    const s = this.state;
    const ranked = s.players.map((p, i) => ({ i, points: this.points(i), tokens: p.tokens, high: this.highest(i) }));
    ranked.sort((a, b) => b.points - a.points || b.tokens - a.tokens || b.high - a.high);
    const top = ranked[0];
    s.winners = ranked.filter((r) => r.points === top.points && r.tokens === top.tokens && r.high === top.high).map((r) => r.i);
    s.phase = "end";
    this.add(`Game over: ${s.winners.map((i) => s.players[i].name).join(" and ")} win.`);
  }
}
