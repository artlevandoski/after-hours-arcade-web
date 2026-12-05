// Loads all art and sound, showing a simple progress bar, then starts the table.

import * as Phaser from "phaser";
import { CABINETS } from "../rules/board";
import { COLORS, FONT } from "../config";
import sheets from "../spritesheets.json";

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super("preload");
  }

  preload() {
    const { width, height } = this.scale;
    const bar = this.add.graphics();
    this.add
      .text(width / 2, height / 2 - 60, "AFTER HOURS ARCADE", { fontFamily: FONT, fontSize: "48px", fontStyle: "bold", color: "#ffd96a" })
      .setOrigin(0.5);
    this.load.on("progress", (p: number) => {
      bar.clear();
      bar.lineStyle(4, COLORS.pink).strokeRoundedRect(width / 2 - 300, height / 2, 600, 36, 12);
      bar.fillStyle(COLORS.pink).fillRoundedRect(width / 2 - 294, height / 2 + 6, 588 * p, 24, 8);
    });

    this.load.setPath("assets/");
    const images = [
      "after-hours-neon-geometrics",
      "arcade-carpet",
      "board-grid",
      "after-hours-arcade-logo",
      "change-machine-tile",
      "gold-token",
      "high-score-wordmark",
      "out-of-order-wordmark",
      "your-score",
      "after-hours-arcade-title-2-to-4",
    ];
    for (const key of images) this.load.image(key, `${key}.webp`);
    for (let i = 1; i <= 4; i++) this.load.image(`player-${i}`, `player-${i}.webp`);
    for (let i = 1; i <= 4; i++) this.load.image(`initials-player-${i}`, `initials-player-${i}.webp`);
    this.load.image("how-to-play-scoring", "how-to-play/how-to-play-scoring.webp");
    for (let i = 1; i <= 16; i++) this.load.image(`round-${i}`, `round-${i}.webp`);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 16]) this.load.image(`storefront-${n}`, `storefront-${n}.webp`);
    for (const c of CABINETS) this.load.image(`cab-${c.art}`, `arcade-machines/${c.art}.webp`);
    this.load.image("sign-1", "token-signs/1_token.webp");
    this.load.image("sign-2", "token-signs/2_tokens.webp");
    this.load.image("sign-3", "token-signs/3_tokens.webp");
    for (const [key, s] of Object.entries(sheets)) {
      this.load.spritesheet(key, `${key}-sheet.png`, { frameWidth: s.frameWidth, frameHeight: s.frameHeight });
    }
    for (const sfx of ["dice-roll", "tokens-received", "machine-unplugged", "new-high-score"]) {
      this.load.audio(sfx, `sfx/${sfx}.wav`);
    }
  }

  create() {
    // Pixel-art pieces stay crisp instead of blurry when scaled
    for (const c of CABINETS) this.textures.get(`cab-${c.art}`).setFilter(Phaser.Textures.FilterMode.NEAREST);
    for (const n of [1, 2, 3]) this.textures.get(`sign-${n}`).setFilter(Phaser.Textures.FilterMode.NEAREST);

    for (const [key, s] of Object.entries(sheets)) {
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: s.frames - 1 }),
        frameRate: 1000 / s.delayMs,
        repeat: -1,
      });
    }
    this.scene.start("table");
  }
}
