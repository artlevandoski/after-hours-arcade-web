// A message panel with optional artwork, a title, body text and up to 3 buttons.
// Used for setup rolls, "are you sure?", results, passing the device and game over.
//
// The Popup itself is the INNER container (game-driven visibility). TableScene puts it
// inside an outer container that the LayoutManager positions ("popup" in the layout files).

import * as Phaser from "phaser";
import { COLORS, FONT } from "../config";
import { Button, panel } from "./widgets";

export const POPUP_W = 800;
export const POPUP_H = 480;

export interface PopupButton {
  label: string;
  onPress: () => void;
  color?: number;
}

export interface PopupContent {
  /** Texture key of artwork shown at the top (wordmarks, token) */
  art?: string;
  /** Height the artwork is drawn at (default 120) */
  artHeight?: number;
  title?: string;
  titleColor?: string;
  /** Title font size (default 46); big numbers use more */
  titleSize?: number;
  body?: string;
  /** Smaller, left-aligned monospace body (used for the final scores) */
  table?: boolean;
  buttons: PopupButton[];
}

const PAD = 36;
const BUTTON_H = 86;

export class Popup extends Phaser.GameObjects.Container {
  private art: Phaser.GameObjects.Image;
  private title: Phaser.GameObjects.Text;
  private bodyText: Phaser.GameObjects.Text;
  private buttons: Button[] = [];
  /** Remembers what is showing, so redraws don't rebuild an unchanged popup */
  private shown = "";

  constructor(scene: Phaser.Scene) {
    super(scene, 0, 0);
    this.add(panel(scene, POPUP_W, POPUP_H, COLORS.pink));
    this.art = scene.add.image(POPUP_W / 2, PAD, "gold-token").setOrigin(0.5, 0);
    this.title = scene.add
      .text(POPUP_W / 2, 0, "", {
        fontFamily: FONT,
        fontSize: "46px",
        fontStyle: "bold",
        color: "#ffd96a",
        align: "center",
        wordWrap: { width: POPUP_W - PAD * 2 },
      })
      .setOrigin(0.5, 0);
    this.bodyText = scene.add
      .text(POPUP_W / 2, 0, "", {
        fontFamily: FONT,
        fontSize: "30px",
        color: "#ffffff",
        align: "center",
        lineSpacing: 6,
        wordWrap: { width: POPUP_W - PAD * 2 },
      })
      .setOrigin(0.5, 0);
    this.add([this.art, this.title, this.bodyText]);
    for (let i = 0; i < 3; i++) {
      const b = new Button(scene, 0, POPUP_H - PAD - BUTTON_H, 240, BUTTON_H, "");
      this.buttons.push(b);
      this.add(b);
    }
    this.setVisible(false);
  }

  show(c: PopupContent) {
    this.setVisible(true);
    const key = JSON.stringify(c, (_k, v) => (typeof v === "function" ? undefined : v));
    // Buttons always get the latest handlers, even if nothing else changed
    c.buttons.forEach((b, i) => this.buttons[i]?.onClick(b.onPress));
    if (key === this.shown) return;
    this.shown = key;

    let y = PAD;
    this.art.setVisible(!!c.art);
    if (c.art) {
      this.art.setTexture(c.art);
      const h = c.artHeight ?? 120;
      this.art.setScale(Math.min(h / this.art.height, (POPUP_W - PAD * 2) / this.art.width));
      this.art.setY(y);
      y += this.art.displayHeight + 12;
    }
    this.title.setVisible(!!c.title).setText(c.title ?? "").setColor(c.titleColor ?? "#ffd96a").setFontSize(c.titleSize ?? 46).setY(y);
    if (c.title) y += this.title.height + 10;

    this.bodyText.setText(c.body ?? "").setY(y);
    if (c.table) {
      this.bodyText.setFontFamily("monospace").setFontSize(30).setAlign("left").setOrigin(0.5, 0);
    } else {
      this.bodyText.setFontFamily(FONT).setFontSize(30).setAlign("center").setOrigin(0.5, 0);
    }
    // Shrink the body if it would run into the buttons
    const room = POPUP_H - PAD - BUTTON_H - 16 - y;
    this.bodyText.setScale(this.bodyText.height > room && room > 0 ? room / this.bodyText.height : 1);

    const n = c.buttons.length;
    const gap = 16;
    const w = n ? Math.min(320, (POPUP_W - PAD * 2 - gap * (n - 1)) / n) : 0;
    const left = (POPUP_W - (w * n + gap * (n - 1))) / 2;
    this.buttons.forEach((b, i) => {
      const spec = c.buttons[i];
      b.setVisible(!!spec);
      if (!spec) return;
      b.setX(left + i * (w + gap));
      b.resize(w);
      b.setColor(spec.color ?? COLORS.pink).setLabel(spec.label);
    });
  }

  hide() {
    this.setVisible(false);
    this.shown = "";
  }
}
