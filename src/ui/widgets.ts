// Small reusable drawing helpers: panels, buttons and dice.

import * as Phaser from "phaser";
import { COLORS, FONT } from "../config";

export function panel(
  scene: Phaser.Scene,
  width: number,
  height: number,
  border: number = COLORS.panelBorder,
  fill: number = COLORS.panelFill,
  radius = 16,
): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(fill, 1).fillRoundedRect(0, 0, width, height, radius);
  g.lineStyle(3, border, 1).strokeRoundedRect(1.5, 1.5, width - 3, height - 3, radius);
  return g;
}

export function label(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = 28,
  color = "#ffffff",
  originX = 0,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, fontStyle: "bold", color })
    .setOrigin(originX, 0.5);
}

export class Button extends Phaser.GameObjects.Container {
  private bg: Phaser.GameObjects.Graphics;
  private text: Phaser.GameObjects.Text;
  private onPress: () => void = () => {};
  w: number;
  h: number;
  private color: number;
  private enabled = true;

  constructor(scene: Phaser.Scene, x: number, y: number, width: number, height: number, text: string, color: number = COLORS.pink) {
    super(scene, x, y);
    this.w = width;
    this.h = height;
    this.color = color;
    this.bg = scene.add.graphics();
    this.text = label(scene, width / 2, height / 2, text, Math.round(height * 0.38), "#ffffff", 0.5);
    this.add([this.bg, this.text]);
    this.draw(false);
    this.setSize(width, height);
    // Containers measure their hit area from the center, so offset the rectangle.
    this.setInteractive(new Phaser.Geom.Rectangle(width / 2, height / 2, width, height), Phaser.Geom.Rectangle.Contains);
    this.on("pointerover", () => this.draw(true));
    this.on("pointerout", () => this.draw(false));
    this.on("pointerup", () => {
      if (this.enabled && this.visible) this.onPress();
    });
    scene.add.existing(this);
  }

  private draw(hover: boolean) {
    const r = Math.min(18, this.h / 3);
    this.bg.clear();
    this.bg.fillStyle(0x000000, 0.35).fillRoundedRect(4, 6, this.w, this.h, r);
    this.bg.fillStyle(this.color, 1).fillRoundedRect(0, 0, this.w, this.h, r);
    this.bg.lineStyle(3, hover ? 0xffffff : 0xffe7f3, hover ? 1 : 0.6).strokeRoundedRect(1.5, 1.5, this.w - 3, this.h - 3, r);
  }

  /** Change the text; long labels shrink to fit the button. */
  setLabel(text: string) {
    this.text.setText(text).setScale(1);
    const room = this.w - 28;
    if (this.text.width > room) this.text.setScale(room / this.text.width);
    return this;
  }

  /** Change the button's size (keeps the text a normal shape). */
  resize(width: number, height = this.h) {
    if (width === this.w && height === this.h) return this;
    this.w = width;
    this.h = height;
    this.text.setPosition(width / 2, height / 2);
    this.setSize(width, height);
    const hit = this.input?.hitArea as Phaser.Geom.Rectangle | undefined;
    hit?.setTo(width / 2, height / 2, width, height);
    this.draw(false);
    return this.setLabel(this.text.text);
  }

  setColor(color: number) {
    if (color !== this.color) {
      this.color = color;
      this.draw(false);
    }
    return this;
  }

  /** Disabled buttons are dimmed and ignore taps. */
  setEnabled(on: boolean) {
    this.enabled = on;
    this.setAlpha(on ? 1 : 0.35);
    return this;
  }

  onClick(fn: () => void) {
    this.onPress = fn;
    return this;
  }
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.25, 0.25], [0.75, 0.75]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.25, 0.22], [0.75, 0.22], [0.25, 0.5], [0.75, 0.5], [0.25, 0.78], [0.75, 0.78]],
};

/** Draw one die at x,y. value 0 draws a blank die. */
export function drawDie(g: Phaser.GameObjects.Graphics, x: number, y: number, size: number, value: number) {
  const r = size * 0.18;
  g.fillStyle(0x000000, 0.35).fillRoundedRect(x + 4, y + 6, size, size, r);
  g.fillStyle(0xfdf6e8, 1).fillRoundedRect(x, y, size, size, r);
  g.lineStyle(3, 0x2b2140, 1).strokeRoundedRect(x, y, size, size, r);
  g.fillStyle(0x1a1426, 1);
  for (const [px, py] of PIPS[value] ?? []) g.fillCircle(x + px * size, y + py * size, size * 0.09);
}
