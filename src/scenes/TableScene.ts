// The main game screen: board, player panels, security patrol, dice, buttons, popup.
//
// PASS-AND-PLAY: one device, players take turns. The screen only READS the game state and
// calls Game methods (see CLAUDE.md rule 5), so online play can send the same calls later.
//
// How a turn looks on screen:
//   - ROLL (dice panel) rolls to move. Glowing squares on the board can be tapped to move.
//   - Machines you can use right now get a colored outline. Tap the machine, or the
//     matching action button (PLAY / PULL PLUG / ATTENDANT, the arrow shows which side).
//   - Questions, results, "pass the device" and game over appear in the popup.
//
// Every top-level piece is registered with the LayoutManager by id. Its position, scale
// and visibility come from src/layout/wide.json or square.json - never hard-code them here.
// Positions INSIDE a piece (e.g. where the token count sits inside a player panel) are
// fixed in this file.
//
// Screens before the game (each is a full-screen layout piece built from Arthur's art):
//   title     after-hours-arcade-title-2-to-4: tap 2 / 3 / 4 PLAYERS (also unlocks iPhone audio)
//   initials  initials-player-N: each player types up to 3 letters
//   rules     how-to-play-scoring (reachable from the title and the "?" button in game)
//
// Dev keys (npm run dev only): E = layout editor, D = load a sample game.

import * as Phaser from "phaser";
import { BOARD, COLORS, FONT, PLAYER_COLORS, PLAYER_CSS } from "../config";
import { LayoutManager, pickLayout, type LayoutName } from "../layout/LayoutManager";
import { LayoutEditor } from "../editor/LayoutEditor";
import { CHANGE_MACHINE_SPOTS, DIRECTIONS, ENTRANCE, NOISE_THRESHOLD, type Direction } from "../rules/board";
import { Game, cryptoRng, type ActionKind, type GameState } from "../rules/Game";
import { makeDemoGame } from "../demo/demoGame";
import { Button, drawDie, label, panel } from "../ui/widgets";
import { Popup, POPUP_H, POPUP_W, type PopupContent } from "../ui/Popup";

const PANEL_W = 395;
const PANEL_H = 88;
const SIDE_W = 600;

const SAVE_KEY = "aha-pass-and-play";
const INITIALS_KEY = "aha-last-initials";
const SCREEN_W = 1920;
const SCREEN_H = 1080;
/** Where the 2 / 3 / 4 PLAYERS buttons are drawn in the title art (art pixels) */
const COUNT_BUTTONS = [
  { players: 2, x: 340, y: 748, w: 398, h: 180, color: 0xff67bb },
  { players: 3, x: 762, y: 748, w: 398, h: 180, color: 0x92ed9a },
  { players: 4, x: 1184, y: 748, w: 398, h: 180, color: 0xffaa66 },
];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const ARROW: Record<Direction, string> = { N: "▲", S: "▼", E: "▶", W: "◀" };
const VERB: Record<ActionKind, string> = { play: "PLAY", unplug: "PULL PLUG", repair: "ATTENDANT" };
const KIND_COLOR: Record<ActionKind, number> = { play: COLORS.pink, unplug: 0x6a3fd0, repair: 0x1f9e8f };
/** Outline colors on the board for machines you can use */
const KIND_FRAME: Record<ActionKind, number> = { play: COLORS.yellow, unplug: 0xb48cff, repair: 0x5ff0dc };
const NEUTRAL = 0x45346a;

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

/** Something the current player can do right now (action button and/or a tappable machine). */
interface Choice {
  label: string;
  color: number;
  run: () => void;
  cabinet?: number;
  kind?: ActionKind;
  enabled?: boolean;
}

/** What we last saw, to spot changes worth a sound or animation */
interface Seen {
  game: Game;
  tokens: number[];
  broken: boolean[];
  owners: (number | null)[];
  round: number;
  guard: number;
}

export class TableScene extends Phaser.Scene {
  layout!: LayoutManager;
  match!: Game;
  demoSeed = 1;
  editor?: LayoutEditor;

  /** Which full screen is showing; "game" = the table */
  private screen: "title" | "initials" | "rules" | "game" = "title";
  /** Where BACK on the rules screen goes */
  private rulesFrom: "title" | "game" = "title";
  /** Initials entry in progress */
  private entry = { players: 2, index: 0, done: [] as string[], text: "", suggested: false };
  /** True while the dice tumble (input waits, results show afterwards) */
  private rolling = false;
  /** New-round announcement (screen only, not part of the rules) */
  private announce: { round: number; guard: number; noise: boolean } | null = null;
  private seen: Seen | null = null;

  private bg!: Phaser.GameObjects.Image;
  private boardBox!: Phaser.GameObjects.Container;
  private highlights!: Phaser.GameObjects.Graphics;
  private ownerFrames!: Phaser.GameObjects.Graphics;
  private actionFrames!: Phaser.GameObjects.Graphics;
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
  private dim!: Phaser.GameObjects.Rectangle;
  private popup!: Popup;
  private helpInner!: Button;
  private backdrop!: Phaser.GameObjects.Rectangle;
  private titleInner!: Phaser.GameObjects.Container;
  private titleGlow!: Phaser.GameObjects.Graphics;
  private howButton!: Button;
  private continueButton!: Button;
  private initialsInner!: Phaser.GameObjects.Container;
  private initialsArt!: Phaser.GameObjects.Image;
  private initialsSlots!: Phaser.GameObjects.Graphics;
  private initialsLetters: Phaser.GameObjects.Text[] = [];
  private initialsHint!: Phaser.GameObjects.Text;
  private initialsOk!: Button;
  private rulesInner!: Phaser.GameObjects.Container;
  private rulesMenuButton!: Button;

  constructor() {
    super("table");
  }

  create() {
    this.layout = this.registry.get("layout") as LayoutManager;
    this.layout.items = [];
    this.cameras.main.setBackgroundColor(COLORS.background);

    this.bg = this.add.image(0, 0, "after-hours-neon-geometrics").setOrigin(0.5).setAlpha(0.18);

    this.buildBoard();
    this.buildPlayerPanels();
    this.buildLogoAndRound();
    this.buildPatrol();
    this.buildDice();
    this.buildActions();
    this.buildStatus();
    this.buildHelpButton();
    this.backdrop = this.add.rectangle(0, 0, SCREEN_W, SCREEN_H, 0x07060d, 1).setOrigin(0);
    this.buildTitle();
    this.buildInitials();
    this.buildRules();
    this.buildPopup();
    this.fitBackground();

    // Start on the title screen (a sample game sits behind it)
    this.match = makeDemoGame(this.demoSeed);
    this.refresh();

    // Typing initials on a real keyboard. A plain browser listener (not Phaser's, which
    // batches keys once per frame) so fast typing arrives in order.
    const onType = (e: KeyboardEvent) => {
      if (this.screen !== "initials" || this.editor?.active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[a-z]$/i.test(e.key)) this.typeLetter(e.key.toUpperCase());
      else if (e.key === "Backspace") this.typeLetter("DEL");
      else if (e.key === "Enter") this.confirmInitials();
      else if (e.key === "Escape") this.initialsBack();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onType);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.removeEventListener("keydown", onType));

    this.input.on("pointerup", (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => this.onBoardTap(p, over));

    // Machines you can use gently pulse
    this.tweens.add({ targets: this.actionFrames, alpha: 0.35, duration: 650, yoyo: true, repeat: -1 });

    if (import.meta.env.DEV) {
      // D: load a different sample game (to check the layout with other states)
      this.input.keyboard?.on("keydown-D", (e: KeyboardEvent) => {
        if (this.editor?.active || this.screen === "initials" || e.defaultPrevented) return;
        this.demoSeed++;
        this.match = makeDemoGame(this.demoSeed, 2 + (this.demoSeed % 3));
        this.screen = "game";
        this.announce = null;
        this.seen = null;
        this.refresh();
      });
      // Layout editor: development only (never included in the published game)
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
    this.dim?.setSize(width, height);
    this.backdrop?.setSize(width, height);
  }

  // ---------- Build: one function per layout item ----------

  private buildBoard() {
    const board = this.add.container(0, 0);
    this.boardBox = board;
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
    this.actionFrames = this.add.graphics();
    board.add([this.ownerFrames, this.actionFrames]);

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
    this.rollButton = new Button(this, 400, 5, 200, 90, "ROLL").onClick(() => this.pressRoll());
    c.add([this.diceGfx, this.rollButton]);
    this.layout.register("dice", c, { width: SIDE_W, height: 105 }, { label: "Dice + Roll button" });
  }

  private buildActions() {
    const c = this.add.container(0, 0);
    for (let i = 0; i < 3; i++) {
      const b = new Button(this, i * 305, 5, 295, 85, "ACTION");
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

  private buildPopup() {
    // Darkens the screen behind the popup (fills the whole screen, so not a layout piece)
    this.dim = this.add.rectangle(0, 0, this.layout.size.width, this.layout.size.height, 0x05040a, 0.5).setOrigin(0);
    const outer = this.add.container(0, 0);
    this.popup = new Popup(this);
    outer.add(this.popup);
    this.layout.register("popup", outer, { width: POPUP_W, height: POPUP_H }, {
      label: "Popup (messages)",
      shownWhen: () => this.popup.visible,
    });
  }

  /** Small "?" button in the game that opens How to Play */
  private buildHelpButton() {
    const outer = this.add.container(0, 0);
    this.helpInner = new Button(this, 0, 0, 84, 84, "?", 0x6a3fd0).onClick(() => this.openRules("game"));
    outer.add(this.helpInner);
    this.layout.register("help", outer, { width: 84, height: 84 }, { label: "How to Play button (?)" });
  }

  /** Title screen: the 2 / 3 / 4 PLAYERS buttons are part of the art; invisible zones sit on them. */
  private buildTitle() {
    const outer = this.add.container(0, 0);
    const inner = this.add.container(0, 0);
    this.titleInner = inner;
    inner.add(this.add.image(0, 0, "after-hours-arcade-title-2-to-4").setOrigin(0));
    this.titleGlow = this.add.graphics();
    inner.add(this.titleGlow);
    for (const b of COUNT_BUTTONS) {
      const zone = this.add.zone(b.x, b.y, b.w, b.h).setOrigin(0).setInteractive({ useHandCursor: true });
      zone.on("pointerover", () => {
        this.titleGlow.clear().lineStyle(10, b.color, 1).strokeRoundedRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8, 22);
      });
      zone.on("pointerout", () => this.titleGlow.clear());
      zone.on("pointerup", () => {
        if (!this.editor?.active && this.screen === "title") this.chooseCount(b.players);
      });
      inner.add(zone);
    }
    this.howButton = new Button(this, 0, 958, 380, 86, "HOW TO PLAY", NEUTRAL).onClick(() => this.openRules("title"));
    this.continueButton = new Button(this, 980, 958, 380, 86, "CONTINUE GAME").onClick(() => this.resumeGame());
    inner.add([this.howButton, this.continueButton]);
    outer.add(inner);
    this.layout.register("title", outer, { width: SCREEN_W, height: SCREEN_H }, {
      label: "Title screen",
      shownWhen: () => inner.visible,
    });
  }

  /** Initials entry: 3 letter boxes and an on-screen keyboard (a real keyboard works too). */
  private buildInitials() {
    const outer = this.add.container(0, 0);
    const inner = this.add.container(0, 0);
    this.initialsInner = inner;
    this.initialsArt = this.add.image(0, 0, "initials-player-1").setOrigin(0);
    this.initialsSlots = this.add.graphics();
    inner.add([this.initialsArt, this.initialsSlots]);
    for (let i = 0; i < 3; i++) {
      const t = this.add
        .text(705 + i * 180 + 75, 380 + 75, "", { fontFamily: FONT, fontSize: "110px", fontStyle: "bold", color: "#ffffff" })
        .setOrigin(0.5);
      this.initialsLetters.push(t);
      inner.add(t);
    }
    // Keyboard: A-Z and DEL in 3 rows of 9
    const keys = [...LETTERS, "DEL"];
    const kw = 130;
    const kh = 100;
    const gap = 12;
    const left = (SCREEN_W - (9 * kw + 8 * gap)) / 2;
    keys.forEach((k, i) => {
      const b = new Button(this, left + (i % 9) * (kw + gap), 570 + Math.floor(i / 9) * (kh + gap), kw, kh, k, k === "DEL" ? 0x6a3fd0 : NEUTRAL);
      b.onClick(() => this.typeLetter(k));
      inner.add(b);
    });
    const right = left + 9 * kw + 8 * gap;
    const back = new Button(this, left, 920, 300, 95, "BACK", NEUTRAL).onClick(() => this.initialsBack());
    this.initialsOk = new Button(this, right - 300, 920, 300, 95, "OK").onClick(() => this.confirmInitials());
    this.initialsHint = this.add
      .text(SCREEN_W / 2, 968, "", { fontFamily: FONT, fontSize: "30px", fontStyle: "bold", color: "#ff67bb", align: "center" })
      .setOrigin(0.5);
    inner.add([back, this.initialsOk, this.initialsHint]);
    outer.add(inner);
    this.layout.register("initials", outer, { width: SCREEN_W, height: SCREEN_H }, {
      label: "Initials screen",
      shownWhen: () => inner.visible,
    });
  }

  /** How to Play, from Arthur's art. */
  private buildRules() {
    const outer = this.add.container(0, 0);
    const inner = this.add.container(0, 0);
    this.rulesInner = inner;
    inner.add(this.add.image(0, 0, "how-to-play-scoring").setOrigin(0));
    // The art still shows "Change Machine: Take 3 tokens" as an action. Tokens only come from
    // LANDING on one, so cover that line until the art is updated.
    const patchBox = this.add.graphics();
    patchBox.fillStyle(0x17132b, 1).fillRect(690, 478, 515, 86);
    const patchText = this.add.text(698, 484, "End your move on one: +3 tokens.\nYour turn ends there.", {
      fontFamily: FONT,
      fontSize: "27px",
      color: "#ffffff",
      lineSpacing: 6,
    });
    const back = new Button(this, 1580, 60, 240, 90, "BACK").onClick(() => this.closeRules());
    this.rulesMenuButton = new Button(this, 1290, 60, 270, 90, "MAIN MENU", NEUTRAL).onClick(() => this.goTitle());
    inner.add([patchBox, patchText, back, this.rulesMenuButton]);
    outer.add(inner);
    this.layout.register("rules", outer, { width: SCREEN_W, height: SCREEN_H }, {
      label: "How to Play screen",
      shownWhen: () => inner.visible,
    });
  }

  // ---------- Title, initials and rules screens ----------

  private goTitle() {
    this.screen = "title";
    window.dispatchEvent(new CustomEvent("afterhours:menu"));
    this.refresh();
  }

  private openRules(from: "title" | "game") {
    if (this.editor?.active || this.rolling) return;
    this.rulesFrom = from;
    this.screen = "rules";
    this.refresh();
  }

  private closeRules() {
    this.screen = this.rulesFrom;
    this.refresh();
  }

  private lastInitials(): string[] {
    try {
      const v = JSON.parse(localStorage.getItem(INITIALS_KEY) ?? "[]");
      return Array.isArray(v) ? v.map(String) : [];
    } catch {
      return [];
    }
  }

  private chooseCount(players: number) {
    const text = this.lastInitials()[0] ?? "";
    this.entry = { players, index: 0, done: [], text, suggested: !!text };
    this.screen = "initials";
    this.refresh();
  }

  private typeLetter(k: string) {
    const e = this.entry;
    // Last game's initials are only a suggestion: typing replaces them
    if (e.suggested) e.text = k === "DEL" ? e.text.slice(0, -1) : "";
    e.suggested = false;
    if (k === "DEL") e.text = e.text.slice(0, -1);
    else if (e.text.length < 3) e.text += k;
    this.refresh();
  }

  /** Initials already used by an earlier player, or "" */
  private initialsTakenBy(): number {
    return this.entry.done.indexOf(this.entry.text);
  }

  private confirmInitials() {
    const e = this.entry;
    if (!e.text || this.initialsTakenBy() >= 0) return;
    e.done.push(e.text);
    e.index++;
    if (e.index < e.players) {
      e.text = this.lastInitials()[e.index] ?? "";
      if (e.done.includes(e.text)) e.text = "";
      e.suggested = !!e.text;
      return this.refresh();
    }
    try {
      localStorage.setItem(INITIALS_KEY, JSON.stringify(e.done));
    } catch {
      /* not saved; fine */
    }
    this.startGame(e.players, e.done);
  }

  private initialsBack() {
    const e = this.entry;
    if (e.index === 0) return this.goTitle();
    e.index--;
    e.text = e.done.pop() ?? "";
    e.suggested = false;
    this.refresh();
  }

  /** Show the right full screen (or none) and fill in its parts. */
  private renderScreens() {
    const on = this.screen;
    this.backdrop.setVisible(on !== "game");
    this.titleInner.setVisible(on === "title");
    this.initialsInner.setVisible(on === "initials");
    this.rulesInner.setVisible(on === "rules");
    this.helpInner.setVisible(on === "game");
    if (this.editor) this.editor.typing = on === "initials";

    if (on === "title") {
      const canContinue = !!this.loadSave();
      this.continueButton.setVisible(canContinue);
      this.howButton.setX(canContinue ? 560 : (SCREEN_W - 380) / 2);
    }
    if (on === "rules") this.rulesMenuButton.setVisible(this.rulesFrom === "game");

    if (on === "initials") {
      const e = this.entry;
      const color = PLAYER_COLORS[e.index];
      this.initialsArt.setTexture(`initials-player-${e.index + 1}`);
      const g = this.initialsSlots.clear();
      for (let i = 0; i < 3; i++) {
        const x = 705 + i * 180;
        const active = i === Math.min(e.text.length, 2) && e.text.length < 3;
        g.fillStyle(0x1c152b, 1).fillRoundedRect(x, 380, 150, 150, 18);
        g.lineStyle(active ? 8 : 4, color, active ? 1 : 0.55).strokeRoundedRect(x, 380, 150, 150, 18);
        this.initialsLetters[i].setText(e.text[i] ?? "").setColor(PLAYER_CSS[e.index]).setAlpha(e.suggested ? 0.55 : 1);
      }
      const taken = this.initialsTakenBy();
      this.initialsOk.setEnabled(e.text.length > 0 && taken < 0);
      this.initialsHint.setText(
        taken >= 0 ? `PLAYER ${taken + 1} ALREADY USES ${e.text}` : e.suggested ? "TYPE TO CHANGE, OK TO KEEP" : "1 TO 3 LETTERS",
      );
      this.initialsHint.setColor(taken >= 0 ? "#ff67bb" : "#9a8bb8");
    }
  }

  // ---------- Starting, saving and running the game ----------

  private startGame(players: number, initials: string[]) {
    this.match = new Game(players, initials, cryptoRng);
    this.screen = "game";
    this.announce = null;
    this.seen = null;
    this.save();
    this.refresh();
    window.dispatchEvent(new CustomEvent("afterhours:gamestart"));
  }

  /**
   * Tell the page a game just ended, with the final standings.
   * The website's Hall of Fame overlay (public/hall-of-fame.js) listens for this.
   */
  private announceGameOver() {
    const g = this.match;
    const s = g.state;
    const standings = s.players
      .map((p, i) => ({ initials: p.initials, points: g.points(i), tokens: p.tokens, high: g.highest(i), winner: s.winners.includes(i) }))
      .sort((a, b) => b.points - a.points || b.tokens - a.tokens || b.high - a.high);
    window.dispatchEvent(
      new CustomEvent("afterhours:gameover", { detail: { players: s.players.length, rounds: s.round, standings } }),
    );
  }

  private loadSave(): GameState | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const state = JSON.parse(raw) as GameState;
      if (state.rulesVersion !== "0.1" || !Array.isArray(state.players) || state.phase === "end") return null;
      return state;
    } catch {
      return null;
    }
  }

  private save() {
    if (this.screen !== "game") return;
    try {
      if (this.match.state.phase === "end") localStorage.removeItem(SAVE_KEY);
      else localStorage.setItem(SAVE_KEY, JSON.stringify(this.match.toJSON()));
    } catch {
      /* private browsing etc. - the game still works, it just isn't saved */
    }
  }

  /** Run one game action, save, then redraw (tumbling the dice first if it rolled). */
  private run(action: () => void, roll = false) {
    if (this.rolling || this.editor?.active) return;
    const wasOver = this.match.state.phase === "end";
    action();
    this.save();
    const rolled = roll && this.match.state.dice.length > 0;
    if (rolled) this.rollDice();
    else this.refresh();
    // Wait for the dice to stop tumbling so the overlay arrives with the game-over screen.
    if (!wasOver && this.match.state.phase === "end") this.time.delayedCall(rolled ? 700 : 0, () => this.announceGameOver());
  }

  private rollDice() {
    this.rolling = true;
    this.sfx("dice-roll");
    this.refresh();
    const count = this.match.state.dice.length;
    this.time.addEvent({
      delay: 60,
      repeat: 9,
      callback: () => this.drawDice(Array.from({ length: count }, () => 1 + Math.floor(Math.random() * 6))),
    });
    this.time.delayedCall(680, () => {
      this.rolling = false;
      this.refresh();
    });
  }

  private pressRoll() {
    const g = this.match;
    const phase = g.state.phase;
    if (phase === "setupRoll") this.run(() => g.rollSetup(), true);
    else if (phase === "roll") this.run(() => g.rollMove(), true);
    else if (phase === "rollPlay") this.run(() => g.play(), true);
  }

  private canRoll(s: GameState): boolean {
    return this.screen === "game" && !this.announce && !this.rolling && (s.phase === "setupRoll" || s.phase === "roll" || s.phase === "rollPlay");
  }

  /** Taps on the board: move to a glowing square, use an outlined machine, or enter. */
  private onBoardTap(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    if (over.length || this.editor?.active || this.rolling || this.screen !== "game" || this.popup.visible) return;
    const b = this.boardBox;
    if (!b.visible) return;
    const cx = Math.floor(((p.x - b.x) / b.scaleX - BOARD.originX) / BOARD.cell);
    const cy = Math.floor(((p.y - b.y) / b.scaleY - BOARD.originY) / BOARD.cell);
    if (cx < 0 || cy < 0 || cx > 9 || cy > 6) return;
    const g = this.match;
    const s = g.state;

    if (s.phase === "enter" && cx === ENTRANCE.x && cy === ENTRANCE.y) return this.run(() => g.enterArcade());

    const cab = s.cabinets.findIndex((c) => c.x === cx && cy >= c.y && cy < c.y + c.height);
    if (cab >= 0) {
      const choice = this.choices(s).find((c) => c.cabinet === cab);
      if (choice) this.run(choice.run);
      return;
    }

    if (s.phase !== "move" && s.phase !== "moveConfirm") return;
    if (s.destination && s.destination.x === cx && s.destination.y === cy) return;
    if (!g.reachable().some((c) => c.x === cx && c.y === cy)) return;
    this.run(() => {
      if (s.phase === "moveConfirm") g.cancelMove();
      g.move(cx, cy);
    });
  }

  /** The action buttons (and tappable machines) for the current moment. */
  private choices(s: GameState): Choice[] {
    if (this.screen !== "game" || this.rolling || this.announce) return [];
    const g = this.match;
    const fromActions = (list: ReturnType<Game["currentActions"]>, act: (d: Direction, k: ActionKind) => void): Choice[] =>
      list.map((a) => ({
        label: `${VERB[a.kind]} ${ARROW[a.direction]}`,
        color: KIND_COLOR[a.kind],
        cabinet: a.cabinet,
        kind: a.kind,
        run: () => act(a.direction, a.kind),
      }));

    switch (s.phase) {
      case "enter":
        return [{ label: "ENTER ARCADE", color: COLORS.pink, run: () => g.enterArcade(), enabled: g.canEnter() }];
      case "roll":
        return fromActions(g.currentActions(), (d, k) => g.actHere(d, k));
      case "move": {
        // CANCEL MOVE: stay where you are (a move of 0), then play here or end the turn.
        // It does not undo the roll, so nobody can re-roll for a better number.
        const o = s.moveOrigin;
        const canStay = g.reachable().some((c) => c.x === o.x && c.y === o.y);
        return [
          ...fromActions(g.currentActions(), (d, k) => g.actHere(d, k)),
          ...(canStay ? [{ label: "CANCEL MOVE", color: NEUTRAL, run: () => g.move(o.x, o.y) }] : []),
        ];
      }
      case "moveConfirm":
        return [
          ...fromActions(g.destinationActions(), (d, k) => g.moveAndAct(d, k)),
          { label: "END TURN", color: NEUTRAL, run: () => g.endMove() },
        ];
      case "face":
      case "action":
        return [
          ...fromActions(g.currentActions(), (d, k) => g.chooseAction(d, k)),
          { label: "PASS", color: NEUTRAL, run: () => g.confirm("pass") },
        ];
      default:
        return [];
    }
  }

  // ---------- Popup content for each moment ----------

  private popupContent(s: GameState): PopupContent | null {
    const g = this.match;
    if (this.screen !== "game" || this.rolling) return null;

    const me = s.players[s.current];
    const myColor = PLAYER_CSS[s.current];
    const cab = s.cabinets[s.selectedCabinet];
    const holder = (c = cab) => (c.owner === null ? c.houseInitials : s.players[c.owner].initials);
    const total = s.dice.reduce((a, b) => a + b, 0);
    const ok = (label: string, onPress: () => void, color: number = COLORS.pink) => ({ label, onPress, color });
    const back = (label = "BACK") => ok(label, () => this.run(() => g.cancelConfirm()), NEUTRAL);

    if (this.announce) {
      const a = this.announce;
      const lines = [
        a.noise ? `Noise! The guard hurried to space ${a.guard}.` : `The guard moved to space ${a.guard}.`,
        a.guard >= 16 ? "LAST ROUND! The guard is at the arcade door." : "",
        `${me.name} (${me.initials}), you're up.`,
      ];
      const art = `round-${a.round}`;
      return {
        art: this.textures.exists(art) ? art : undefined,
        artHeight: 130,
        title: this.textures.exists(art) ? undefined : `ROUND ${a.round}`,
        body: lines.filter(Boolean).join("\n"),
        buttons: [ok("READY", () => { this.announce = null; this.refresh(); })],
      };
    }

    switch (s.phase) {
      case "setupRoll":
        return {
          title: s.setupTie ? "TIE FOR FIRST!" : "STARTING TOKENS",
          titleColor: s.setupTie ? "#ff67bb" : undefined,
          body: s.setupTie
            ? `${me.name} (${me.initials}), roll again.\nThe lowest roll goes first.`
            : `${me.name} (${me.initials}), roll the die.\nYou start with your roll + 2 tokens.\nThe lowest roll goes first.`,
          buttons: [ok("ROLL", () => this.pressRoll())],
        };
      case "setupResult":
        return {
          title: `${me.initials} ROLLED ${s.dice[0]}`,
          titleColor: myColor,
          body: s.setupTie ? "" : `${me.name} starts with ${me.tokens} tokens.`,
          buttons: [ok("NEXT", () => this.run(() => g.nextSetup()))],
        };
      case "setupFirst":
        return {
          title: `${me.initials} GOES FIRST!`,
          titleColor: myColor,
          body: "Turns go clockwise.\nIn round 1, everyone must enter the arcade.",
          buttons: [ok("START", () => this.run(() => g.continueAfterSetup()))],
        };
      case "confirm":
        switch (s.pendingAction) {
          case "unplug": {
            const noisy = g.brokenCount() + 1 >= NOISE_THRESHOLD;
            return {
              title: `PULL THE PLUG ON ${cab.name.toUpperCase()}?`,
              body:
                `${holder()}'s score of ${cab.score} is wiped. It stays out of order until someone calls the attendant.` +
                (noisy ? `\n${NOISE_THRESHOLD}+ broken machines make the guard hurry!` : ""),
              buttons: [ok("PULL THE PLUG", () => this.run(() => g.resolveConfirm()), KIND_COLOR.unplug), back("CANCEL")],
            };
          }
          case "repair":
            return {
              title: "CALL THE ATTENDANT?",
              body: `Pay 1 token to fix ${cab.name}.\nIt gets a new house score.`,
              buttons: [ok("CALL (1 TOKEN)", () => this.run(() => g.resolveConfirm(), true), KIND_COLOR.repair), back("CANCEL")],
            };
          case "endMove": {
            const dest = s.destination;
            const moved = !!dest && (dest.x !== me.x || dest.y !== me.y);
            const change = moved && s.changeMachines.some((c) => c.x === dest!.x && c.y === dest!.y);
            const canAct = g.destinationActions().length > 0;
            return {
              title: "END YOUR TURN HERE?",
              body: change ? "You land on a change machine: +3 tokens!" : canAct ? "You could still use a machine from here." : "",
              buttons: [ok("END TURN", () => this.run(() => g.resolveConfirm())), back()],
            };
          }
          case "endRepair":
            return {
              title: "END YOUR TURN?",
              body: `You won't play ${cab.name} this turn.`,
              buttons: [ok("END TURN", () => this.run(() => g.resolveConfirm())), back()],
            };
          case "pass":
            return {
              title: "PASS?",
              body: "End your turn without using a machine.",
              buttons: [ok("PASS", () => this.run(() => g.resolveConfirm())), back()],
            };
          default:
            return { title: "ARE YOU SURE?", buttons: [ok("YES", () => this.run(() => g.resolveConfirm())), back("NO")] };
        }
      case "result": {
        const end = ok("END TURN", () => this.run(() => g.confirmResult()));
        switch (s.outcome) {
          case "highScore":
            return {
              art: "high-score-wordmark",
              artHeight: 150,
              title: String(total),
              titleSize: 96,
              titleColor: myColor,
              body: `${me.initials} takes ${cab.name}!`,
              buttons: [end],
            };
          case "noBeat":
            return {
              art: "your-score",
              artHeight: 70,
              title: String(total),
              titleSize: 96,
              body: `Not enough. ${holder()} keeps ${cab.name} with ${cab.score}.`,
              buttons: [end],
            };
          case "unplug":
            return {
              art: "out-of-order-wordmark",
              artHeight: 150,
              title: cab.name.toUpperCase(),
              titleColor: "#ff3f6a",
              body: "Its score is wiped. It stays broken until someone calls the attendant.",
              buttons: [end],
            };
          case "noise":
            return {
              art: "out-of-order-wordmark",
              artHeight: 130,
              title: "SOMETHING'S WRONG!",
              titleColor: "#ff3f6a",
              body: `${g.brokenCount()} machines are out of order.\nThe guard will hurry at the end of the round!`,
              buttons: [end],
            };
          case "tokens":
            return {
              art: "gold-token",
              artHeight: 120,
              title: "+3 TOKENS!",
              body: "You landed on a change machine.",
              buttons: [end],
            };
          default:
            return { title: s.message || "DONE", buttons: [end] };
        }
      }
      case "repairOffer": {
        const canPlay = me.tokens >= cab.cost;
        const buttons = [ok("END TURN", () => this.run(() => g.endAfterRepair()), NEUTRAL)];
        if (canPlay) buttons.unshift(ok(`PLAY (${cab.cost} TOKEN${cab.cost > 1 ? "S" : ""})`, () => this.run(() => g.playAfterRepair())));
        return {
          title: "FIXED!",
          titleColor: "#5ff0dc",
          body: `${cab.name} works again.\nNew house score: ${cab.houseInitials} ${cab.house}` + (canPlay ? "" : "\nNot enough tokens to play it now."),
          buttons,
        };
      }
      case "handoff":
        return {
          title: `${me.initials}'S TURN`,
          titleColor: myColor,
          body: `Pass the device to ${me.name}.`,
          buttons: [ok("I'M READY", () => this.run(() => g.confirmHandoff()))],
        };
      case "end": {
        const ranked = s.players
          .map((p, i) => ({ p, i, pts: g.points(i), high: g.highest(i) }))
          .sort((a, b) => b.pts - a.pts || b.p.tokens - a.p.tokens || b.high - a.high);
        const rows = ranked.map(({ p, i, pts }) => {
          const star = s.winners.includes(i) ? "★" : " ";
          return `${star} ${p.initials.padEnd(3)}  ${String(pts).padStart(2)} PTS  ${String(p.tokens).padStart(2)} TOKEN${p.tokens === 1 ? "" : "S"}`;
        });
        const names = s.winners.map((w) => s.players[w].initials).join(" & ");
        return {
          title: s.winners.length > 1 ? `${names} TIE!` : `${names} WINS!`,
          titleColor: PLAYER_CSS[s.winners[0]],
          body: "SECURITY! EVERYBODY OUT!\n\n" + rows.join("\n"),
          table: true,
          buttons: [
            ok("PLAY AGAIN", () => this.startGame(s.players.length, s.players.map((p) => p.initials))),
            ok("MAIN MENU", () => this.goTitle(), NEUTRAL),
          ],
        };
      }
      default:
        return null;
    }
  }

  private resumeGame() {
    const state = this.loadSave();
    if (!state) return this.goTitle();
    this.match = Game.fromJSON(state, cryptoRng);
    this.screen = "game";
    this.announce = null;
    this.seen = null;
    this.refresh();
    window.dispatchEvent(new CustomEvent("afterhours:gamestart"));
  }

  private statusLine(s: GameState): string {
    if (this.screen !== "game") return "";
    const me = s.players[s.current];
    const I = me.initials;
    if (this.rolling) return "ROLLING...";
    if (this.announce) return `ROUND ${s.round}`;
    switch (s.phase) {
      case "setupRoll": return s.setupTie ? `TIE! ${I} ROLLS AGAIN` : `${I}: ROLL FOR STARTING TOKENS`;
      case "setupResult":
      case "setupFirst": return s.setupNotice.toUpperCase();
      case "enter": return `${I}: ENTER THE ARCADE`;
      case "roll": return this.match.currentActions().length ? `${I}: ROLL TO MOVE, OR ACT HERE` : `${I}: ROLL TO MOVE`;
      case "move":
        return this.match.currentActions().length
          ? `${I}: MOVE UP TO ${s.moveLimit}, OR USE A MACHINE HERE`
          : `${I}: MOVE UP TO ${s.moveLimit} - TAP A SQUARE`;
      case "moveConfirm": return this.match.destinationActions().length ? `${I}: USE A MACHINE OR END TURN` : `${I}: END TURN HERE?`;
      case "face":
      case "action": return `${I}: CHOOSE AN ACTION`;
      case "rollPlay": {
        const c = s.cabinets[s.selectedCabinet];
        return `${I}: ROLL ${c.dice} DICE - BEAT ${c.score}`;
      }
      case "end": return `GAME OVER - ${s.winners.map((w) => s.players[w].initials).join(" & ")} WIN!`;
      default: return `${I}'S TURN`;
    }
  }

  // ---------- Sounds and little animations when things change ----------

  private sfx(key: string) {
    if (this.cache.audio.exists(key)) this.sound.play(key, { volume: 0.7 });
  }

  private noticeChanges(s: GameState) {
    if (this.rolling) return;
    const prev = this.seen;
    this.seen = {
      game: this.match,
      tokens: s.players.map((p) => p.tokens),
      broken: s.cabinets.map((c) => c.broken),
      owners: s.cabinets.map((c) => c.owner),
      round: s.round,
      guard: s.guard,
    };
    if (!prev || prev.game !== this.match || this.screen !== "game") return;

    s.players.forEach((p, i) => {
      const gained = p.tokens - prev.tokens[i];
      if (gained > 0) {
        this.floatText(i, `+${gained}`);
        this.sfx("tokens-received");
      }
    });
    if (s.cabinets.some((c, i) => c.broken && !prev.broken[i])) this.sfx("machine-unplugged");
    if (s.cabinets.some((c, i) => c.owner !== null && c.owner !== prev.owners[i])) this.sfx("new-high-score");
    if (s.guard !== prev.guard) {
      this.tweens.add({ targets: this.officer, y: this.officer.y - 30, duration: 160, yoyo: true, repeat: 2 });
    }
    if (s.round > prev.round && s.phase !== "end") {
      this.announce = { round: s.round, guard: s.guard, noise: s.lastNoise };
      this.roundImage.setAlpha(0);
      this.tweens.add({ targets: this.roundImage, alpha: 1, duration: 700 });
    }
  }

  /** "+3" rising from a player's panel */
  private floatText(player: number, text: string) {
    const it = this.layout.get(`player${player + 1}`);
    if (!it || it.visible === false) return;
    const t = label(this, it.x + PANEL_W * 0.75 * it.scale, it.y + (PANEL_H / 2) * it.scale, text, 48, "#ffd96a", 0.5)
      .setStroke("#1a1426", 6)
      .setDepth(5000);
    this.tweens.add({ targets: t, y: t.y - 70, alpha: 0, duration: 1400, ease: "Cubic.easeOut", onComplete: () => t.destroy() });
  }

  // ---------- Render: draw everything from the game state ----------

  refresh() {
    const s = this.match.state;
    this.noticeChanges(s);
    this.renderState(s);
  }

  private drawDice(values: number[]) {
    this.diceGfx.clear();
    (values.length ? values : [0]).forEach((v, i) => drawDie(this.diceGfx, i * 98, 5, 88, v));
  }

  renderState(s: GameState) {
    const g = this.match;
    const cellX = (x: number) => BOARD.originX + x * BOARD.cell;
    const cellY = (y: number) => BOARD.originY + y * BOARD.cell;
    const popup = this.popupContent(s);
    const choices = popup ? [] : this.choices(s);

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

    // Machines the current player can use right now
    this.actionFrames.clear();
    for (const c of choices) {
      if (c.cabinet === undefined || !c.kind) continue;
      const cab = s.cabinets[c.cabinet];
      this.actionFrames
        .lineStyle(8, KIND_FRAME[c.kind], 1)
        .strokeRoundedRect(cellX(cab.x) - 2, cellY(cab.y) - 2, BOARD.cell + 4, BOARD.cell * cab.height + 4, 10);
    }

    // Squares you can move to, the chosen destination, and the entrance
    this.highlights.clear();
    const square = (x: number, y: number, color: number, alpha = 1) =>
      this.highlights.lineStyle(6, color, alpha).strokeRect(cellX(x) + 5, cellY(y) + 5, BOARD.cell - 10, BOARD.cell - 10);
    const showMoves = !popup && !this.rolling && (s.phase === "move" || s.phase === "moveConfirm");
    if (showMoves) {
      for (const c of g.reachable()) {
        this.highlights.fillStyle(COLORS.highlight, s.phase === "move" ? 0.18 : 0.08).fillRect(cellX(c.x) + 5, cellY(c.y) + 5, BOARD.cell - 10, BOARD.cell - 10);
        square(c.x, c.y, COLORS.highlight, s.phase === "move" ? 1 : 0.45);
      }
    }
    if (s.destination && (s.phase === "moveConfirm" || s.phase === "confirm")) square(s.destination.x, s.destination.y, COLORS.destination);
    if (s.phase === "enter" && !popup) square(ENTRANCE.x, ENTRANCE.y, COLORS.destination);

    // Player pieces (players not yet inside wait in a small cluster on the entrance).
    // While choosing a destination, the current player's piece previews it.
    const waiting = s.players.map((p, i) => (!p.entered ? i : -1)).filter((i) => i >= 0);
    const previewing = !!s.destination && (s.phase === "moveConfirm" || (s.phase === "confirm" && s.pendingAction === "endMove"));
    this.pieces.forEach((piece, i) => {
      const p = s.players[i];
      piece.setVisible(!!p);
      if (!p) return;
      (piece.getByName("initials") as Phaser.GameObjects.Text).setText(p.initials);
      const arrow = piece.getByName("arrow") as Phaser.GameObjects.Triangle;
      const [dx, dy] = DIRECTIONS[p.facing];
      arrow.setPosition(dx * 50, dy * 50).setAngle({ N: 0, E: 90, S: 180, W: 270 }[p.facing]).setVisible(p.entered);
      piece.setAlpha(1);
      if (previewing && i === s.current) {
        piece.setPosition(cellX(s.destination!.x) + 60, cellY(s.destination!.y) + 60).setScale(1).setAlpha(0.75);
        arrow.setVisible(false);
      } else if (p.entered) {
        piece.setPosition(cellX(p.x) + 60, cellY(p.y) + 60).setScale(1);
      } else {
        const k = waiting.indexOf(i);
        piece.setPosition(cellX(ENTRANCE.x) + 32 + (k % 2) * 56, cellY(ENTRANCE.y) + 32 + Math.floor(k / 2) * 56).setScale(0.6);
      }
    });
    // Current player's piece on top
    this.boardBox.bringToTop(this.pieces[s.current]);

    // Player panels
    this.panels.forEach((v, i) => {
      const p = s.players[i];
      v.inner.setVisible(!!p);
      if (!p) return;
      v.initials.setText(p.initials);
      v.tokens.setText(String(p.tokens));
      v.points.setText(`${g.points(i)} PTS`);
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
    const broken = g.brokenCount();
    this.noiseText.setText(
      s.lastNoise ? "NOISE! GUARD IS HURRYING!" : broken >= NOISE_THRESHOLD && s.phase !== "end" ? "GUARD WILL HURRY!" : "",
    );

    // Dice (blank dice show how many you're about to roll)
    if (!this.rolling) {
      let dice = s.dice;
      if (this.screen === "game" && (s.phase === "setupRoll" || s.phase === "enter" || s.phase === "roll")) dice = [0];
      if (this.screen === "game" && s.phase === "rollPlay") dice = Array(s.cabinets[s.selectedCabinet].dice).fill(0);
      this.drawDice(dice);
    }
    this.rollButton.setEnabled(this.canRoll(s));

    // Action buttons
    const n = choices.length;
    const w = n ? Math.min(295, (SIDE_W - 10 * (n - 1)) / n) : 295;
    this.actionButtons.forEach((b, i) => {
      const c = choices[i];
      b.setVisible(!!c);
      if (!c) return;
      b.setX(i * (w + 10)).resize(w).setColor(c.color).setLabel(c.label).setEnabled(c.enabled !== false);
      b.onClick(() => this.run(c.run));
    });

    // Status line (shrinks long messages to fit)
    this.statusText.setText(this.statusLine(s)).setScale(1);
    if (this.statusText.width > SIDE_W - 30) this.statusText.setScale((SIDE_W - 30) / this.statusText.width);

    this.renderScreens();

    // Popup
    this.dim.setVisible(!!popup);
    if (popup) this.popup.show(popup);
    else this.popup.hide();

    this.editor?.refresh();
  }
}
