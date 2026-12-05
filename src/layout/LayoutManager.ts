// Layout system: every movable piece of the screen gets its position, size and visibility
// from a layout file instead of from the code.
//
//   src/layout/wide.json    1920 x 1080  (PCs, laptops, TVs, phones sideways)
//   src/layout/square.json  1440 x 1080  (iPads and other squarer screens)
//
// The game picks the layout that best fits the screen shape. The in-game editor (press E
// while running `npm run dev`) changes these values and saves them back to the files.

import type * as Phaser from "phaser";
import wide from "./wide.json";
import square from "./square.json";

export type LayoutName = "wide" | "square";

export interface LayoutItem {
  x: number;
  y: number;
  scale: number;
  visible?: boolean;
}

export interface LayoutFile {
  name: LayoutName;
  width: number;
  height: number;
  items: Record<string, LayoutItem>;
}

/** Anything with a position and scale (Image, Container, Text, Sprite...). */
type Placeable = Phaser.GameObjects.GameObject &
  Phaser.GameObjects.Components.Transform &
  Phaser.GameObjects.Components.Visible;

export interface Registered {
  id: string;
  obj: Placeable;
  /** Unscaled size, measured from the object's top-left corner */
  width: number;
  height: number;
  /** Locked items (like the background) can only be picked with Tab in the editor */
  locked: boolean;
  /** Friendly name shown in the editor */
  label: string;
  /**
   * For pieces the game shows and hides (popup, menu screens): returns false while hidden,
   * so the editor doesn't grab them by clicking. Tab still reaches them.
   */
  shownWhen?: () => boolean;
}

export const LAYOUTS: Record<LayoutName, LayoutFile> = {
  wide: wide as LayoutFile,
  square: square as LayoutFile,
};

/** Screens narrower than this (width / height) use the square layout. */
const SQUARE_BELOW_ASPECT = 1.55;

export function pickLayout(viewWidth: number, viewHeight: number): LayoutName {
  return viewWidth / viewHeight < SQUARE_BELOW_ASPECT ? "square" : "wide";
}

export class LayoutManager {
  current: LayoutName;
  /** Live copies of both layouts (the editor changes these, then saves them) */
  data: Record<LayoutName, LayoutFile>;
  items: Registered[] = [];
  /** Set by the editor to stop the layout switching automatically while you work */
  forced: LayoutName | null = null;

  constructor(initial: LayoutName) {
    this.current = initial;
    this.data = structuredClone(LAYOUTS);
  }

  get file(): LayoutFile {
    return this.data[this.current];
  }

  /**
   * Put an object under layout control. `defaults` is used the first time an id
   * appears (and is then written into the layout the next time you save).
   */
  register(
    id: string,
    obj: Placeable,
    size: { width: number; height: number },
    opts: { locked?: boolean; label?: string; defaults?: Partial<LayoutItem>; shownWhen?: () => boolean } = {},
  ) {
    for (const name of Object.keys(this.data) as LayoutName[]) {
      const items = this.data[name].items;
      if (!items[id]) items[id] = { x: 0, y: 0, scale: 1, ...opts.defaults };
    }
    this.items.push({ id, obj, width: size.width, height: size.height, locked: !!opts.locked, label: opts.label ?? id, shownWhen: opts.shownWhen });
    this.applyOne(id);
  }

  get(id: string): LayoutItem {
    return this.file.items[id];
  }

  get size() {
    return { width: this.file.width, height: this.file.height };
  }

  applyOne(id: string) {
    const reg = this.items.find((r) => r.id === id);
    const item = this.file.items[id];
    if (!reg || !item) return;
    reg.obj.setPosition(item.x, item.y);
    reg.obj.setScale(item.scale);
    reg.obj.setVisible(item.visible !== false);
  }

  applyAll() {
    for (const r of this.items) this.applyOne(r.id);
  }

  /** Switch layouts. Returns true if it changed. */
  setLayout(name: LayoutName): boolean {
    if (name === this.current) return false;
    this.current = name;
    this.applyAll();
    return true;
  }
}
