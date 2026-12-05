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

// Tablets and phones: go full screen on the first tap, hiding Safari's address bar and tabs.
// Browsers only allow this from a tap. iPad Safari supports it; iPhone Safari doesn't
// (there, "Add to Home Screen" is the way to get full screen).
// The whole page goes full screen (not just the canvas) so the website's overlays stay visible.
// If a player leaves full screen on purpose, we don't force it back until the next game or menu.
type FsDoc = Document & { webkitFullscreenElement?: Element | null };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };
const fsDoc = document as FsDoc;
const isFullscreen = () => !!(fsDoc.fullscreenElement || fsDoc.webkitFullscreenElement);
const installedApp = matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches;
const touchDevice = matchMedia("(pointer: coarse)").matches;
let autoFullscreen = touchDevice && !installedApp;

const goFullscreen = () => {
  if (!autoFullscreen || isFullscreen()) return;
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) el.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    else el.webkitRequestFullscreen?.();
  } catch {
    /* not supported here (e.g. iPhone Safari) */
  }
};
const onFullscreenChange = () => {
  if (!isFullscreen()) autoFullscreen = false; // the player chose to leave
};
window.addEventListener("pointerup", goFullscreen);
document.addEventListener("fullscreenchange", onFullscreenChange);
document.addEventListener("webkitfullscreenchange", onFullscreenChange);
for (const ev of ["afterhours:gamestart", "afterhours:menu"]) {
  window.addEventListener(ev, () => (autoFullscreen = touchDevice && !installedApp));
}
