// Converts the original artwork in art-source/ into smaller WebP files in public/assets/.
// Run with:  npm run art
// Add new art to art-source/ and run this again. Originals are never changed.
// The officer GIFs are turned into sprite sheets (a row of frames) so Phaser can animate them.

import sharp from "sharp";
import { readdir, mkdir, copyFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const SRC = "art-source";
const OUT = "public/assets";

// Largest width each file needs on a 1920x1080 screen (anything not listed keeps its size,
// capped at 1920). Shrinking art to the size it is actually shown at saves a lot of download.
const MAX_WIDTH = {
  "after-hours-arcade-logo.png": 900,
  "change-machine-tile.png": 256,
  "gold-token.png": 192,
  "storefront-8.png": 512,
  "high-score-wordmark.png": 1100,
  "out-of-order-wordmark.png": 1100,
  "round-16.png": 800,
  "wordmarks/how-to-play-wordmark.png": 1100,
  "player-1.png": 430,
  "player-2.png": 430,
  "player-3.png": 430,
  "player-4.png": 430,
};

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const sheets = {};
let before = 0;
let after = 0;

for await (const file of walk(SRC)) {
  const rel = path.relative(SRC, file).split(path.sep).join("/");
  const ext = path.extname(rel).toLowerCase();
  await mkdir(path.join(OUT, path.dirname(rel)), { recursive: true });
  before += (await stat(file)).size;

  if (ext === ".png") {
    const out = path.join(OUT, rel.replace(/\.png$/i, ".webp"));
    const meta = await sharp(file).metadata();
    const max = Math.min(MAX_WIDTH[rel] ?? 1920, meta.width);
    // Small pixel art (cabinets, token signs) is kept lossless so every pixel stays crisp.
    const lossless = /^(arcade-machines|token-signs)\//.test(rel);
    await sharp(file)
      .resize({ width: max })
      .webp(lossless ? { lossless: true } : { quality: 88, alphaQuality: 95, effort: 5 })
      .toFile(out);
    after += (await stat(out)).size;
  } else if (ext === ".gif") {
    // Animated GIF -> horizontal sprite sheet PNG
    const img = sharp(file, { animated: true });
    const meta = await img.metadata();
    const frames = meta.pages ?? 1;
    const frameH = meta.pageHeight ?? meta.height;
    const frameW = meta.width;
    const parts = [];
    for (let i = 0; i < frames; i++) {
      const buf = await sharp(file, { page: i }).png().toBuffer();
      parts.push({ input: buf, left: i * frameW, top: 0 });
    }
    const out = path.join(OUT, rel.replace(/\.gif$/i, "-sheet.png"));
    await sharp({
      create: { width: frameW * frames, height: frameH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite(parts)
      .png({ compressionLevel: 9 })
      .toFile(out);
    sheets[path.basename(rel, ".gif")] = { frameWidth: frameW, frameHeight: frameH, frames, delayMs: meta.delay?.[0] ?? 100 };
    after += (await stat(out)).size;
  } else {
    // Sounds and anything else: copy as-is
    const out = path.join(OUT, rel);
    await copyFile(file, out);
    after += (await stat(out)).size;
  }
}

// Frame info for the animations, read by the game code (src/scenes/PreloadScene.ts)
await writeFile("src/spritesheets.json", JSON.stringify(sheets, null, 2) + "\n");
const mb = (n) => (n / 1024 / 1024).toFixed(1) + " MB";
console.log(`Art optimized: ${mb(before)} -> ${mb(after)}`);
