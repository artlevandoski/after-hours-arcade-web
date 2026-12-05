// In-game layout editor (development only).
//
//   E            turn edit mode on/off
//   Click        select a piece (click again on overlapping pieces? use Tab)
//   Drag         move it
//   Mouse wheel  resize it (hold Shift for fine steps)
//   + / -        resize it
//   Arrow keys   nudge 1 pixel (hold Shift for 10)
//   Tab          select the next piece (Shift+Tab = previous); includes hidden pieces
//   H            hide / show the selected piece in this layout
//   G            grid on/off (pieces snap to 10 px while it's on)
//   L            preview the other layout (wide 1920x1080 <-> square 1440x1080)
//   Ctrl+Z       undo
//   Ctrl+S       save (or click SAVE) -> writes src/layout/wide.json and square.json
//   Esc          deselect
//
// Saving goes through a small Vite plugin (vite-plugins/layoutSave.ts) that only runs
// during `npm run dev`.

import * as Phaser from "phaser";
import type { LayoutItem, LayoutManager, LayoutName, Registered } from "../layout/LayoutManager";
import { pickLayout } from "../layout/LayoutManager";
import { FONT } from "../config";

const SNAP = 10;
const DEPTH = 100000;

interface Snapshot {
  layout: LayoutName;
  id: string;
  item: LayoutItem;
}

export class LayoutEditor {
  active = false;
  /** Set by the game while someone types (initials), so letter keys don't open the editor */
  typing = false;
  private selected: Registered | null = null;
  private hover: Registered | null = null;
  private drag: { px: number; py: number; x: number; y: number } | null = null;
  private undoStack: Snapshot[] = [];
  private grid = false;
  private dirty = false;

  private blocker: Phaser.GameObjects.Zone;
  private gfx: Phaser.GameObjects.Graphics;
  private hud: Phaser.GameObjects.Text;
  private help: Phaser.GameObjects.Text;
  private saveBtn: Phaser.GameObjects.Text;
  private toast: Phaser.GameObjects.Text;

  constructor(
    private scene: Phaser.Scene,
    private layout: LayoutManager,
    private switchLayout: (name: LayoutName) => void,
  ) {
    const s = scene;
    // Invisible sheet over the whole screen: while editing, clicks go to the editor, not the game
    this.blocker = s.add.zone(0, 0, 4000, 4000).setOrigin(0).setDepth(DEPTH - 1).setInteractive();
    this.blocker.setVisible(false);
    this.blocker.disableInteractive();

    this.gfx = s.add.graphics().setDepth(DEPTH);
    const textStyle = { fontFamily: FONT, fontSize: "22px", color: "#ffffff", backgroundColor: "#000000cc", padding: { x: 12, y: 8 } };
    this.hud = s.add.text(12, 12, "", { ...textStyle, color: "#ffd96a", fontStyle: "bold" }).setDepth(DEPTH + 1);
    this.help = s.add
      .text(12, 0, "Drag = move   Wheel/+/- = size   Arrows = nudge   Tab = next   H = hide   G = grid   L = other layout   Ctrl+Z = undo   Ctrl+S = save   E = exit", {
        ...textStyle,
        fontSize: "18px",
      })
      .setDepth(DEPTH + 1);
    this.saveBtn = s.add
      .text(0, 12, "  SAVE  ", { fontFamily: FONT, fontSize: "28px", fontStyle: "bold", color: "#ffffff", backgroundColor: "#e31a83", padding: { x: 14, y: 8 } })
      .setDepth(DEPTH + 1);
    this.toast = s.add
      .text(0, 0, "", { fontFamily: FONT, fontSize: "30px", fontStyle: "bold", color: "#1a1426", backgroundColor: "#92ed9a", padding: { x: 18, y: 10 } })
      .setOrigin(0.5)
      .setDepth(DEPTH + 2)
      .setVisible(false);

    this.setVisible(false);
    this.position();

    s.input.keyboard?.on("keydown", (e: KeyboardEvent) => this.onKey(e));
    s.input.on("pointerdown", (p: Phaser.Input.Pointer) => this.onDown(p));
    s.input.on("pointermove", (p: Phaser.Input.Pointer) => this.onMove(p));
    s.input.on("pointerup", () => (this.drag = null));
    s.input.on("wheel", (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => this.onWheel(p, dy));
    s.events.on(Phaser.Scenes.Events.UPDATE, () => this.draw());

    window.addEventListener("beforeunload", (e) => {
      if (this.dirty) e.preventDefault();
    });
  }

  // ----- public hooks used by the scene -----

  /** Called when the scene redraws (e.g. a new demo game). */
  refresh() {
    /* overlay redraws every frame; nothing extra needed */
  }

  /** Called after the layout (wide/square) changes. */
  onLayoutChanged() {
    this.position();
  }

  // ----- mode -----

  private toggle() {
    this.active = !this.active;
    this.setVisible(this.active);
    if (this.active) {
      this.blocker.setInteractive();
      this.flash("EDIT MODE", "#ffd96a");
    } else {
      this.blocker.disableInteractive();
      this.selected = this.hover = null;
      this.drag = null;
      // Back to automatic layout choice
      this.layout.forced = null;
      this.switchLayout(pickLayout(window.innerWidth, window.innerHeight));
      if (this.dirty) this.flash("Unsaved changes! Press E then Ctrl+S to save", "#ff67bb");
    }
  }

  private setVisible(v: boolean) {
    for (const o of [this.gfx, this.hud, this.help, this.saveBtn]) o.setVisible(v);
  }

  private position() {
    const { width, height } = this.layout.size;
    this.help.setPosition(12, height - this.help.height - 12);
    this.saveBtn.setPosition(width - this.saveBtn.width - 12, 12);
    this.toast.setPosition(width / 2, height / 2);
  }

  // ----- selection helpers -----

  private bounds(r: Registered) {
    const it = this.layout.get(r.id);
    return new Phaser.Geom.Rectangle(it.x, it.y, r.width * it.scale, r.height * it.scale);
  }

  private hit(x: number, y: number): Registered | null {
    const list = this.layout.items.filter(
      (r) => !r.locked && this.layout.get(r.id).visible !== false && (!r.shownWhen || r.shownWhen()),
    );
    for (let i = list.length - 1; i >= 0; i--) {
      if (this.bounds(list[i]).contains(x, y)) return list[i];
    }
    return null;
  }

  private remember(r: Registered) {
    this.undoStack.push({ layout: this.layout.current, id: r.id, item: { ...this.layout.get(r.id) } });
    if (this.undoStack.length > 200) this.undoStack.shift();
  }

  private change(r: Registered, patch: Partial<LayoutItem>) {
    Object.assign(this.layout.get(r.id), patch);
    this.layout.applyOne(r.id);
    this.dirty = true;
  }

  private snap(v: number) {
    return this.grid ? Math.round(v / SNAP) * SNAP : Math.round(v);
  }

  // ----- input -----

  private onDown(p: Phaser.Input.Pointer) {
    if (!this.active) return;
    const sb = this.saveBtn.getBounds();
    if (sb.contains(p.worldX, p.worldY)) return void this.save();
    const r = this.hit(p.worldX, p.worldY);
    this.selected = r;
    if (r) {
      this.remember(r);
      const it = this.layout.get(r.id);
      this.drag = { px: p.worldX, py: p.worldY, x: it.x, y: it.y };
    }
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (!this.active) return;
    if (this.drag && this.selected && p.isDown) {
      this.change(this.selected, {
        x: this.snap(this.drag.x + p.worldX - this.drag.px),
        y: this.snap(this.drag.y + p.worldY - this.drag.py),
      });
    } else {
      this.hover = this.hit(p.worldX, p.worldY);
    }
  }

  private onWheel(p: Phaser.Input.Pointer, dy: number) {
    if (!this.active || !this.selected) return;
    const fine = (p.event as WheelEvent | undefined)?.shiftKey;
    this.resize(this.selected, dy > 0 ? -1 : 1, !!fine);
  }

  /** Grow or shrink around the piece's center so it doesn't jump. */
  private resize(r: Registered, dir: number, fine: boolean, record = true) {
    if (record) this.remember(r);
    const it = this.layout.get(r.id);
    const step = fine ? 0.01 : 0.05;
    const scale = Math.max(0.05, Math.round((it.scale + dir * step) * 100) / 100);
    const cx = it.x + (r.width * it.scale) / 2;
    const cy = it.y + (r.height * it.scale) / 2;
    this.change(r, { scale, x: Math.round(cx - (r.width * scale) / 2), y: Math.round(cy - (r.height * scale) / 2) });
  }

  private onKey(e: KeyboardEvent) {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (k === "e" || k === "E") {
      // Skip while typing initials (defaultPrevented = the game already used this key)
      if (!ctrl && !((this.typing || e.defaultPrevented) && !this.active)) this.toggle();
      return;
    }
    if (!this.active) return;

    if (ctrl && (k === "s" || k === "S")) {
      e.preventDefault();
      return void this.save();
    }
    if (ctrl && (k === "z" || k === "Z")) {
      e.preventDefault();
      return this.undo();
    }
    if (k === "Tab") {
      e.preventDefault();
      const list = this.layout.items;
      const i = this.selected ? list.indexOf(this.selected) : -1;
      this.selected = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
      return;
    }
    if (k === "g" || k === "G") {
      this.grid = !this.grid;
      return this.flash(this.grid ? "Grid ON (snap 10px)" : "Grid OFF", "#ffd96a");
    }
    if (k === "l" || k === "L") {
      const next: LayoutName = this.layout.current === "wide" ? "square" : "wide";
      this.layout.forced = next;
      this.switchLayout(next);
      this.selected = null;
      return this.flash(`Editing ${next.toUpperCase()} layout`, "#55e7ff");
    }
    if (k === "Escape") {
      this.selected = null;
      return;
    }

    const r = this.selected;
    if (!r) return;
    const it = this.layout.get(r.id);
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[k]) {
      e.preventDefault();
      this.remember(r);
      this.change(r, { x: it.x + arrows[k][0], y: it.y + arrows[k][1] });
    } else if (k === "+" || k === "=") {
      this.resize(r, 1, e.shiftKey);
    } else if (k === "-" || k === "_") {
      this.resize(r, -1, e.shiftKey);
    } else if (k === "h" || k === "H") {
      this.remember(r);
      this.change(r, { visible: it.visible === false ? true : false });
    }
  }

  private undo() {
    const snap = this.undoStack.pop();
    if (!snap) return this.flash("Nothing to undo", "#ffd96a");
    if (snap.layout !== this.layout.current) {
      this.layout.forced = snap.layout;
      this.switchLayout(snap.layout);
    }
    this.layout.data[snap.layout].items[snap.id] = { ...snap.item };
    this.layout.applyOne(snap.id);
    this.selected = this.layout.items.find((r) => r.id === snap.id) ?? null;
    this.dirty = true;
  }

  // ----- saving -----

  private async save() {
    try {
      for (const name of ["wide", "square"] as LayoutName[]) {
        const res = await fetch("/__layout/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, layout: this.layout.data[name] }),
        });
        if (!res.ok) throw new Error(await res.text());
      }
      this.dirty = false;
      this.flash("Saved! (wide.json + square.json)", "#92ed9a");
    } catch (err) {
      console.error(err);
      this.flash("Save failed - is `npm run dev` running?", "#ff67bb");
    }
  }

  private flash(text: string, color: string) {
    this.toast.setText(text).setBackgroundColor(color).setVisible(true).setAlpha(1);
    this.scene.tweens.killTweensOf(this.toast);
    this.scene.tweens.add({ targets: this.toast, alpha: 0, delay: 1100, duration: 400, onComplete: () => this.toast.setVisible(false) });
  }

  // ----- drawing the overlay -----

  private draw() {
    if (!this.active) return;
    const g = this.gfx;
    const { width, height } = this.layout.size;
    g.clear();

    if (this.grid) {
      for (let x = 0; x <= width; x += 20) g.lineStyle(1, 0xffffff, x % 100 === 0 ? 0.3 : 0.12).lineBetween(x, 0, x, height);
      for (let y = 0; y <= height; y += 20) g.lineStyle(1, 0xffffff, y % 100 === 0 ? 0.3 : 0.12).lineBetween(0, y, width, y);
    }
    // Center guides
    g.lineStyle(1, 0x55e7ff, 0.25).lineBetween(width / 2, 0, width / 2, height).lineBetween(0, height / 2, width, height / 2);

    for (const r of this.layout.items) {
      if (r.locked) continue;
      if (r.shownWhen && !r.shownWhen() && r !== this.selected) continue;
      const b = this.bounds(r);
      const hidden = this.layout.get(r.id).visible === false;
      g.lineStyle(2, hidden ? 0xff3f6a : 0xffffff, hidden ? 0.5 : 0.22).strokeRectShape(b);
    }
    if (this.hover && this.hover !== this.selected) g.lineStyle(3, 0x55e7ff, 0.9).strokeRectShape(this.bounds(this.hover));
    if (this.selected) {
      const b = this.bounds(this.selected);
      g.lineStyle(4, 0xffd96a, 1).strokeRectShape(b);
      g.fillStyle(0xffd96a, 1);
      for (const [cx, cy] of [[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]]) g.fillRect(cx - 6, cy - 6, 12, 12);
    }

    const sel = this.selected;
    const it = sel ? this.layout.get(sel.id) : null;
    this.hud.setText(
      `LAYOUT EDITOR  -  ${this.layout.current.toUpperCase()} ${width}x${height}${this.layout.forced ? " (preview)" : ""}${this.grid ? "  -  GRID" : ""}${this.dirty ? "  -  UNSAVED" : ""}\n` +
        (sel && it
          ? `${sel.label} [${sel.id}]   x ${it.x}   y ${it.y}   scale ${it.scale.toFixed(2)}   ${Math.round(sel.width * it.scale)}x${Math.round(sel.height * it.scale)}${it.visible === false ? "   HIDDEN" : ""}`
          : "Click a piece to select it"),
    );
  }
}
