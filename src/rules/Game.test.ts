// Run with:  npm test
import { describe, expect, it } from "vitest";
import { Game, seededRng, type Rng } from "./Game";
import { ENTRANCE, isWalkable } from "./board";

/** Plays one complete game by picking random legal choices. */
function playRandomGame(players: number, seed: number) {
  const rng = seededRng(seed);
  const pick: Rng = seededRng(seed * 7 + 1);
  const g = new Game(players, [], rng, 0);
  let steps = 0;
  while (g.state.phase !== "end") {
    if (++steps > 20000) throw new Error(`Game stuck in phase ${g.state.phase}`);
    const s = g.state;
    switch (s.phase) {
      case "setupRoll": g.rollSetup(); break;
      case "setupResult": g.nextSetup(); break;
      case "setupFirst": g.continueAfterSetup(); break;
      case "enter": g.enterArcade(); if (s.phase === "enter") throw new Error("Entrance blocked"); break;
      case "roll": {
        const acts = g.currentActions();
        if (acts.length && pick.int(3) === 0 && !(s.round === 1 && s.players.some((p) => !p.entered))) {
          const a = acts[pick.int(acts.length)];
          g.actHere(a.direction, a.kind);
        } else g.rollMove();
        break;
      }
      case "move": {
        const cells = g.reachable();
        expect(cells.length).toBeGreaterThan(0);
        const c = cells[pick.int(cells.length)];
        expect(isWalkable(c.x, c.y)).toBe(true);
        g.move(c.x, c.y);
        break;
      }
      case "moveConfirm": {
        const acts = g.destinationActions();
        if (acts.length && pick.int(2) === 0) {
          const a = acts[pick.int(acts.length)];
          g.moveAndAct(a.direction, a.kind);
        } else {
          g.endMove();
          g.resolveConfirm();
        }
        break;
      }
      case "face": g.face(g.cabinetDirections()[0]); break;
      case "action": g.confirm("pass"); g.resolveConfirm(); break;
      case "rollPlay": g.play(); break;
      case "confirm": g.resolveConfirm(); break;
      case "result": g.confirmResult(); break;
      case "repairOffer": if (pick.int(2)) g.playAfterRepair(); else { g.endAfterRepair(); g.resolveConfirm(); } break;
      case "handoff": g.confirmHandoff(); break;
    }
    for (const p of g.state.players) expect(p.tokens).toBeGreaterThanOrEqual(0);
  }
  return g;
}

describe("After Hours Arcade rules", () => {
  it("sets up 8 cabinets with house scores and 2 change machines", () => {
    const g = new Game(4, ["ART", "BOB", "CAT", "DAN"], seededRng(1), 0);
    expect(g.state.cabinets).toHaveLength(8);
    expect(g.state.changeMachines).toHaveLength(2);
    for (const c of g.state.cabinets) expect(c.score).toBe(c.house);
    expect(g.state.players.every((p) => p.x === ENTRANCE.x && p.y === ENTRANCE.y)).toBe(true);
  });

  it("gives starting tokens of d4 + 2", () => {
    const g = new Game(2, [], seededRng(5), 0);
    g.rollSetup();
    expect(g.state.players[0].tokens).toBeGreaterThanOrEqual(3);
    expect(g.state.players[0].tokens).toBeLessThanOrEqual(6);
  });

  it("only lets players walk on hallways", () => {
    expect(isWalkable(0, 1)).toBe(true);
    expect(isWalkable(1, 1)).toBe(false);
    expect(isWalkable(4, 3)).toBe(true);
    expect(isWalkable(10, 0)).toBe(false);
  });

  it("survives save/restore through JSON", () => {
    const g = new Game(3, [], seededRng(9), 0);
    g.rollSetup();
    const copy = Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())), seededRng(9));
    expect(copy.state).toEqual(g.state);
  });

  it("plays 300 random games to the end without getting stuck", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const g = playRandomGame(2 + (seed % 3), seed);
      expect(g.state.winners.length).toBeGreaterThan(0);
      expect(g.state.guard).toBe(16);
    }
  });
});
