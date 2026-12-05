// Makes the app icons (home screen, browser tab) from the gold token art.
// Run with:  npm run icons
// Output goes to public/icons/. The original art-source/gold-token.png is never changed.

import sharp from "sharp";
import { mkdir } from "node:fs/promises";

const SRC = "art-source/gold-token.png";
const OUT = "public/icons";
// Same deep purple as the game's panels, so the icon matches the game
const BG = { r: 0x1c, g: 0x15, b: 0x2b, alpha: 1 };

await mkdir(OUT, { recursive: true });

/** Token centered on a solid square. `fill` = how much of the square the token covers. */
async function icon(size, fill, file) {
  const token = await sharp(SRC).resize(Math.round(size * fill)).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: token, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/${file}`);
}

await icon(180, 0.84, "apple-touch-icon.png"); // iPhone / iPad home screen
await icon(192, 0.84, "icon-192.png"); // Android home screen
await icon(512, 0.84, "icon-512.png"); // Android splash / install
await icon(512, 0.66, "icon-maskable-512.png"); // Android shapes (circle, squircle) crop the edges
console.log("Icons written to public/icons/");
