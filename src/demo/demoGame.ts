// Builds a sample game in progress so the layout stage has something real to show
// (owned cabinets, broken cabinets, tokens, the guard partway along).
// Press D in the game to see a different sample.

import { Game, seededRng } from "../rules/Game";

export function makeDemoGame(seed: number, players = 4, steps = 140): Game {
  const g = new Game(players, ["ART", "MEG", "DAN", "SUE"].slice(0, players), seededRng(seed), 0);
  const pick = seededRng(seed * 31 + 7);
  for (let i = 0; i < steps && g.state.phase !== "end"; i++) {
    const s = g.state;
    switch (s.phase) {
      case "setupRoll": g.rollSetup(); break;
      case "setupResult": g.nextSetup(); break;
      case "setupFirst": g.continueAfterSetup(); break;
      case "enter": g.enterArcade(); break;
      case "roll": g.rollMove(); break;
      case "move": {
        const cells = g.reachable();
        const c = cells[pick.int(cells.length)];
        g.move(c.x, c.y);
        break;
      }
      case "moveConfirm": {
        const acts = g.destinationActions();
        if (acts.length) {
          // Prefer playing; sometimes pull the plug, to show broken cabinets
          const a = acts.find((x) => x.kind === "play" && pick.int(4) > 0) ?? acts[pick.int(acts.length)];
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
      case "repairOffer": g.endAfterRepair(); g.resolveConfirm(); break;
      case "handoff": g.confirmHandoff(); break;
    }
  }
  // Stop on a "your turn" moment so the dice and buttons have something to show
  for (let i = 0; i < 40 && g.state.phase !== "roll" && g.state.phase !== "end"; i++) {
    const s = g.state;
    if (s.phase === "handoff") g.confirmHandoff();
    else if (s.phase === "result") g.confirmResult();
    else if (s.phase === "confirm") g.resolveConfirm();
    else if (s.phase === "move") { const c = g.reachable()[0]; g.move(c.x, c.y); }
    else if (s.phase === "moveConfirm") { g.endMove(); g.resolveConfirm(); }
    else if (s.phase === "rollPlay") g.play();
    else if (s.phase === "action") { g.confirm("pass"); g.resolveConfirm(); }
    else if (s.phase === "face") g.face(g.cabinetDirections()[0]);
    else if (s.phase === "repairOffer") { g.endAfterRepair(); g.resolveConfirm(); }
    else if (s.phase === "enter") g.enterArcade();
    else break;
  }
  if (g.state.phase === "roll") g.state.dice = [1 + pick.int(6)];
  return g;
}
