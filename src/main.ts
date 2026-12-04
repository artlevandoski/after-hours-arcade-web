// Entry point: creates the Phaser game and picks the starting layout.

import * as Phaser from "phaser";
import { LayoutManager, pickLayout } from "./layout/LayoutManager";
import { PreloadScene } from "./scenes/PreloadScene";
import { TableScene } from "./scenes/TableScene";

const layout = new LayoutManager(pickLayout(window.innerWidth, window.innerHeight));

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  backgroundColor: "#07060d",
  scale: {
    // Draw at a fixed design size (1920x1080 or 1440x1080) and scale to fit any screen
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: layout.size.width,
    height: layout.size.height,
  },
  input: { mouse: { preventDefaultWheel: true } },
  scene: [PreloadScene, TableScene],
});

game.registry.set("layout", layout);

// Handy for debugging in the browser console: window.aha.game, window.aha.layout
(window as unknown as { aha: object }).aha = { game, layout };
