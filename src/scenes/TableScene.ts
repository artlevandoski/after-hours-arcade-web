// The main game screen: board, player panels, security patrol, dice, buttons.
//
// LAYOUT STAGE: right now this shows a sample game in progress (press D for another one)
// so you can arrange everything with the layout editor (press E). Game rules get wired
// to the dice and buttons in the next phase - see CLAUDE.md.
//
// Every top-level piece is registered with the LayoutManager by id. Its position, scale
// and visibility come from src/layout/wide.json or square.json - never hard-code them here.
// Positions INSIDE a piece (e.g. where the token count sits inside a player panel) are
// fixed in this file.

import * as Phaser from "phaser";
import { BOARD, COLORS, FONT, PLAYER_COLORS, PLAYER_CSS } from "../config";
import { LayoutManager, pickLayout, type LayoutName } from "../layout/LayoutManager";
import { LayoutEditor } from "../editor/LayoutEditor";
import { CHANGE_MACHINE_SPOTS, DIRECTIONS, ENTRANCE } from "../rules/board";
import type { Game, GameState } from "../rules/Game";
import { makeDemoGame } from "../demo/demoGame";
import { Button, drawDie, label, panel } from "../ui/widgets";

const PANEL_W = 395;
const PANEL_H = 88;
const SIDE_W = 600;

interface CabinetView {
  machine: Phaser.GameObjects.Image;
  sign: Phaser.GameObjects.Image;
  score: Phaser.GameObjects.Text;
  broken: Phaser.GameObjects.Text;
}

interface PlayerPanelView {
  inner: Phaser.GameObjects.Container;
  glow: Phaser.GameObjects.Graphics;
  initials: Phaser.GameObjects.Text;
  tokens: Phaser.GameObjects.Text;
  points: Phaser.GameObjects.Text;
}

export class TableScene extends Phaser.Scene {
  layout!: LayoutManager;
  match!: Game;
  demoSeed = 1;
  editor?: LayoutEditor;

  private bg!: Phaser.GameObjects.Image;
  private highlights!: Phaser.GameObjects.Graphics;
  private ownerFrames!: Phaser.GameObjects.Graphics;
  private changeMachines: Phaser.GameObjects.Image[] = [];
  private cabinets: CabinetView[] = [];
  private pieces: Phaser.GameObjects.Container[] = [];
  private panels: PlayerPanelView[] = [];
  private roundImage!: Phaser.GameObjects.Image;
  private roundText!: Phaser.GameObjects.Text;
  private storefront!: Phaser.GameObjects.Image;
  private officer!: Phaser.GameObjects.Sprite;
  private track!: Phaser.GameObjects.Graphics;
  private trackNumbers: Phaser.GameObjects.Text[] = [];
  private noiseText!: Phaser.GameObjects.Text;
  private diceGfx!: Phaser.GameObjects.Graphics;
  private rollButton!: Button;
  private actionButtons: Button[] = [];
  private statusText!: Phaser.GameObjects.Text;

  constructor() {
    super("table");
  }

  create() {
    this.layout = this.registry.get("layout") as LayoutManager;
    this.layout.items = [];
    this.cameras.main.setBackgroundColor(COLORS.background);

    this.bg = this.add.image(0, 0, "after-hours-neon-geometrics").setOrigin(0.5).setAlpha(0.18);
    this.fitBackground();

    this.buildBoard();
    this.buildPlayerPanels();
    this.buildLogoAndRound();
    this.buildPatrol();
    this.buildDice();
    this.buildActions();
    this.buildStatus();

    this.match = makeDemoGame(this.demoSeed);
    this.renderState(this.match.state);

    // Keyboard shortcuts for the layout stage
    this.input.keyboard?.on("keydown-D", () => {
      if (this.editor?.active) return;
      this.demoSeed++;
      this.match = makeDemoGame(this.demoSeed, 2 + (this.demoSeed % 3));
      this.renderState(this.match.state);
    });

    // Layout editor: development only (never included in the published game)
    if (import.meta.env.DEV) {
      this.editor = new LayoutEditor(this, this.layout, (name) => this.switchLayout(name));
    }

    // Pick the layout that fits the screen, now and whenever the window changes shape
    const onResize = () => this.switchLayout(this.layout.forced ?? pickLayout(window.innerWidth, window.innerHeight));
    window.addEventListener("resize", onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener("resize", onResize));
  }

  switchLayout(name: LayoutName) {
    if (!this.layout.setLayout(name)) return;
    this.scale.setGameSize(this.layout.size.width, this.layout.size.height);
    this.fitBackground();
    this.editor?.onLayoutChanged();
  }

  private fitBackground() {
    const { width, height } = this.layout.size;
    const s = Math.max(width / this.bg.width, height / this.bg.height);
    this.bg.setPosition(width / 2, height / 2).setScale(s);
  }

  // ---------- Build: one function per layout item ----------

  private buildBoard() {
    const board = this.add.container(0, 0);
    board.add(this.add.image(0, 0, "board-grid").setOrigin(0));

    for (const spot of CHANGE_MACHINE_SPOTS) {
      const img = this.add
        .image(BOARD.originX + spot.x * BOARD.cell + 3, BOARD.originY + spot.y * BOARD.cell + 3, "change-machine-tile")
        .setOrigin(0)
        .setDisplaySize(BOARD.cell - 6, BOARD.cell - 6);
      this.changeMachines.push(img);
      board.add(img);
    }

    this.highlights = this.add.graphics();
    board.add(this.highlights);

    for (let i = 0; i < 8; i++) {
      const machine = this.add.image(0, 0, "cab-abyss_patrol").setOrigin(0);
      const sign = this.add.image(0, 0, "sign-1").setOrigin(0.5);
      const score = this.add
        .text(0, 0, "", { fontFamily: "monospace", fontSize: "17px", fontStyle: "bold", color: "#7dfcff", align: "center" })
        .setOrigin(0.5);
      const broken = this.add
        .text(0, 0, "OUT OF\nORDER", { fontFamily: FONT, fontSize: "22px", fontStyle: "bold", color: "#ff3f6a", align: "center", stroke: "#000000", strokeThickness: 5 })
        .setOrigin(0.5)
        .setAngle(-12);
      this.cabinets.push({ machine, sign, score, broken });
      board.add([machine, sign, score, broken]);
    }
    this.ownerFrames = this.add.graphics();
    board.add(this.ownerFrames);

    for (let p = 0; p < 4; p++) {
      const piece = this.add.container(0, 0);
      const g = this.add.graphics();
      g.fillStyle(0x000000, 0.4).fillCircle(3, 5, 38);
      g.fillStyle(PLAYER_COLORS[p], 1).fillCircle(0, 0, 38);
      g.lineStyle(4, 0x1a1426, 1).strokeCircle(0, 0, 38);
      const arrow = this.add.triangle(0, -50, 0, 12, 12, -6, -12, -6, 0xffffff).setName("arrow");
      const txt = this.add
        .text(0, 0, "", { fontFamily: FONT, fontSize: "24px", fontStyle: "bold", color: "#1a1426" })
        .setOrigin(0.5)
        .setName("initials");
      piece.add([g, arrow, txt]);
      this.pieces.push(piece);
      board.add(piece);
    }

    this.layout.register("board", board, { width: BOARD.width, height: BOARD.height }, { label: "Game board" });
  }

  private buildPlayerPanels() {
    for (let p = 0; p < 4; p++) {
      const outer = this.add.container(0, 0);
      const inner = this.add.container(0, 0);
      const glow = this.add.graphics();
      glow.lineStyle(10, PLAYER_COLORS[p], 0.35).strokeRoundedRect(-4, -4, PANEL_W + 8, PANEL_H + 8, 20);
      const bg = panel(this, PANEL_W, PANEL_H, PLAYER_COLORS[p]);
      const word = this.add.image(10, PANEL_H / 2, `player-${p + 1}`).setOrigin(0, 0.5);
      word.setScale(56 / word.height);
      const initials = label(this, 150, PANEL_H / 2, "AAA", 32, PLAYER_CSS[p]);
      const coin = this.add.image(232, PANEL_H / 2, "gold-token").setOrigin(0, 0.5);
      coin.setScale(36 / coin.height);
      const tokens = label(this, 273, PANEL_H / 2, "0", 30);
      const points = label(this, PANEL_W - 14, PANEL_H / 2, "0 PTS", 22, "#ffd96a", 1);
      inner.add([glow, bg, word, initials, coin, tokens, points]);
      outer.add(inner);
      this.panels.push({ inner, glow, initials, tokens, points });
      this.layout.register(`player${p + 1}`, outer, { width: PANEL_W, height: PANEL_H }, { label: `Player ${p + 1} panel` });
    }
  }

  private buildLogoAndRound() {
    const logo = this.add.image(0, 0, "after-hours-arcade-logo").setOrigin(0);
    this.layout.register("logo", logo, { width: logo.width, height: logo.height }, { label: "Logo" });

    const round = this.add.container(0, 0);
    this.roundImage = this.add.image(0, 0, "round-1").setOrigin(0);
    this.roundText = label(this, 400, 112, "", 64, "#ffd96a", 0.5);
    round.add([this.roundImage, this.roundText]);
    this.layout.register("round", round, { width: 800, height: 224 }, { label: "Round banner" });
  }

  private buildPatrol() {
    const c = this.add.container(0, 0);
    const title = label(this, 0, 16, "SECURITY PATROL", 28, "#ffd96a");
    this.storefront = this.add.image(0, 40, "storefront-1").setOrigin(0).setDisplaySize(280, 280);
    const frame = this.add.graphics();
    frame.lineStyle(4, COLORS.panelBorder, 1).strokeRoundedRect(0, 40, 280, 280, 10);
    this.officer = this.add.sprite(140, 245, "officer").setDisplaySize(150, 150);
    this.officer.play("officer");
    this.track = this.add.graphics();
    for (let i = 0; i < 16; i++) {
      const tx = 340 + (i % 4) * 70;
      const ty = 75 + Math.floor(i / 4) * 70;
      this.trackNumbers.push(label(this, tx, ty, String(i + 1), 22, "#ffffff", 0.5));
    }
    this.noiseText = label(this, 310, 325, "", 20, "#ff3f9a");
    c.add([title, this.storefront, frame, this.officer, this.track, ...this.trackNumbers, this.noiseText]);
    this.layout.register("patrol", c, { width: SIDE_W, height: 340 }, { label: "Security patrol" });
  }

  private buildDice() {
    const c = this.add.container(0, 0);
    this.diceGfx = this.add.graphics();
    this.rollButton = new Button(this, 400, 5, 200, 90, "ROLL");
    c.add([this.diceGfx, this.rollButton]);
    this.layout.register("dice", c, { width: SIDE_W, height: 105 }, { label: "Dice + Roll button" });
  }

  private buildActions() {
    const c = this.add.container(0, 0);
    for (let i = 0; i < 2; i++) {
      const b = new Button(this, i * 305, 5, 295, 85, "ACTION", i === 0 ? COLORS.pink : 0x6a3fd0);
      this.actionButtons.push(b);
      c.add(b);
    }
    this.layout.register("actions", c, { width: SIDE_W, height: 100 }, { label: "Action buttons" });
  }

  private buildStatus() {
    const c = this.add.container(0, 0);
    c.add(panel(this, SIDE_W, 70));
    this.statusText = label(this, SIDE_W / 2, 35, "", 26, "#ffffff", 0.5);
    c.add(this.statusText);
    this.layout.register("status", c, { width: SIDE_W, height: 70 }, { label: "Status message" });
  }

  // ---------- Render: draw everything from the game state ----------

  renderState(s: GameState) {
    const cellX = (x: number) => BOARD.originX + x * BOARD.cell;
    const cellY = (y: number) => BOARD.originY + y * BOARD.cell;

    // Change machines (only 2 of the 4 corners are active each game)
    CHANGE_MACHINE_SPOTS.forEach((spot, i) => {
      this.changeMachines[i].setVisible(s.changeMachines.some((c) => c.x === spot.x && c.y === spot.y));
    });

    // Cabinets
    this.ownerFrames.clear();
    s.cabinets.forEach((cab, i) => {
      const v = this.cabinets[i];
      const x = cellX(cab.x);
      const y = cellY(cab.y);
      v.machine.setTexture(`cab-${cab.art}`).setPosition(x, y).setDisplaySize(BOARD.cell, BOARD.cell * cab.height);
      v.machine.setTint(cab.broken ? 0x555566 : 0xffffff);
      v.sign.setTexture(`sign-${cab.cost}`).setPosition(x + 60, y + 197);
      const who = cab.owner === null ? cab.houseInitials : s.players[cab.owner].initials;
      v.score.setPosition(x + 60, y + 119).setText(cab.broken ? "--" : `${who}\n${cab.score}`);
      v.score.setColor(cab.owner === null ? "#7dfcff" : PLAYER_CSS[cab.owner]);
      v.broken.setPosition(x + 60, y + 120).setVisible(cab.broken);
      if (cab.owner !== null && !cab.broken) {
        this.ownerFrames.lineStyle(5, PLAYER_COLORS[cab.owner], 1).strokeRoundedRect(x + 3, y + 3, BOARD.cell - 6, BOARD.cell * cab.height - 6, 8);
      }
    });

    // Highlights for moving
    this.highlights.clear();
    if (s.phase === "move") {
      for (const c of this.match.reachable()) {
        this.highlights.lineStyle(6, COLORS.highlight, 1).strokeRect(cellX(c.x) + 5, cellY(c.y) + 5, BOARD.cell - 10, BOARD.cell - 10);
      }
    }
    if (s.destination) {
      this.highlights.lineStyle(6, COLORS.destination, 1).strokeRect(cellX(s.destination.x) + 5, cellY(s.destination.y) + 5, BOARD.cell - 10, BOARD.cell - 10);
    }

    // Player pieces (players not yet inside wait in a small cluster on the entrance)
    const waiting = s.players.map((p, i) => (!p.entered ? i : -1)).filter((i) => i >= 0);
    this.pieces.forEach((piece, i) => {
      const p = s.players[i];
      piece.setVisible(!!p);
      if (!p) return;
      (piece.getByName("initials") as Phaser.GameObjects.Text).setText(p.initials);
      const arrow = piece.getByName("arrow") as Phaser.GameObjects.Triangle;
      const [dx, dy] = DIRECTIONS[p.facing];
      arrow.setPosition(dx * 50, dy * 50).setAngle({ N: 0, E: 90, S: 180, W: 270 }[p.facing]).setVisible(p.entered);
      if (p.entered) {
        piece.setPosition(cellX(p.x) + 60, cellY(p.y) + 60).setScale(1);
      } else {
        const k = waiting.indexOf(i);
        piece.setPosition(cellX(ENTRANCE.x) + 32 + (k % 2) * 56, cellY(ENTRANCE.y) + 32 + Math.floor(k / 2) * 56).setScale(0.6);
      }
    });

    // Player panels
    this.panels.forEach((v, i) => {
      const p = s.players[i];
      v.inner.setVisible(!!p);
      if (!p) return;
      v.initials.setText(p.initials);
      v.tokens.setText(String(p.tokens));
      v.points.setText(`${this.match.points(i)} PTS`);
      v.glow.setVisible(i === s.current && s.phase !== "end");
    });

    // Round banner
    const roundKey = `round-${s.round}`;
    const hasArt = s.phase !== "end" && this.textures.exists(roundKey);
    this.roundImage.setVisible(hasArt);
    if (hasArt) this.roundImage.setTexture(roundKey).setDisplaySize(800, (800 * this.roundImage.height) / this.roundImage.width);
    this.roundText.setText(s.phase === "end" ? "SECURITY! EVERYBODY OUT!" : hasArt ? "" : `ROUND ${s.round}`);

    // Security patrol
    const store = s.guard === 16 ? 16 : ((s.guard - 1) % 8) + 1;
    this.storefront.setTexture(`storefront-${store}`).setDisplaySize(280, 280);
    this.track.clear();
    for (let i = 0; i < 16; i++) {
      const tx = 340 + (i % 4) * 70;
      const ty = 75 + Math.floor(i / 4) * 70;
      const pos = i + 1;
      if (pos === s.guard) this.track.fillStyle(COLORS.pink, 1).fillCircle(tx, ty, 28);
      else if (pos < s.guard) this.track.fillStyle(0x3a2d55, 1).fillCircle(tx, ty, 26);
      else this.track.lineStyle(3, COLORS.panelBorder, 1).strokeCircle(tx, ty, 26);
      this.trackNumbers[i].setColor(pos < s.guard ? "#7a6a99" : "#ffffff");
    }
    this.noiseText.setText(s.lastNoise ? "NOISE! GUARD IS HURRYING!" : "");

    // Dice
    this.diceGfx.clear();
    const dice = s.dice.length ? s.dice : [0];
    dice.forEach((v, i) => drawDie(this.diceGfx, i * 98, 5, 88, v));

    // Action buttons (placeholders until rules are wired up)
    const sample = s.phase === "roll" ? this.match.currentActions().map((a) => a.kind.toUpperCase()) : [];
    const labels = [sample[0] ?? "PLAY MACHINE", "END TURN"];
    this.actionButtons.forEach((b, i) => b.setLabel(labels[i]));

    // Status line
    const player = s.players[s.current];
    this.statusText.setText(
      s.phase === "end"
        ? `GAME OVER - ${s.winners.map((w) => s.players[w].initials).join(" & ")} WIN!`
        : `${player.initials}'S TURN  -  ${s.phase === "roll" ? "Roll the die" : s.phase}`,
    );

    this.editor?.refresh();
  }
}
