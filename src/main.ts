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

// Keep a copy on the device so the published game opens with no internet.
// Not in `npm run dev` (it would serve stale files while you work). Needs https.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

// Keep the tablet screen from dimming/locking during a game (where the browser allows it).
// Browsers only allow this after a tap, and drop it when the app is in the background.
type WakeLockNav = Navigator & { wakeLock?: { request(type: "screen"): Promise<{ released: boolean }> } };
let wake: { released: boolean } | null = null;
const keepAwake = () => {
  const nav = navigator as WakeLockNav;
  if (!nav.wakeLock || document.visibilityState !== "visible" || (wake && !wake.released)) return;
  nav.wakeLock.request("screen").then((w) => (wake = w)).catch(() => {});
};
window.addEventListener("pointerup", keepAwake);
document.addEventListener("visibilitychange", keepAwake);
