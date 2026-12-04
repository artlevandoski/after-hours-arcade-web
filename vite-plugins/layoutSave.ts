// Dev-only Vite plugin: lets the in-game layout editor save positions to disk.
// The editor POSTs JSON to /__layout/save and this writes src/layout/<name>.json.
// It only exists while running `npm run dev`; the published game cannot change your files.

import type { Plugin } from "vite";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const ALLOWED = new Set(["wide", "square"]);

export function layoutSavePlugin(): Plugin {
  return {
    name: "aha-layout-save",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__layout/save", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          return res.end("POST only");
        }
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", async () => {
          try {
            const { name, layout } = JSON.parse(body);
            if (!ALLOWED.has(name)) throw new Error(`Unknown layout "${name}"`);
            const file = path.resolve(server.config.root, "src/layout", `${name}.json`);
            await writeFile(file, JSON.stringify(layout, null, 2) + "\n");
            server.config.logger.info(`  layout saved -> src/layout/${name}.json`);
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ ok: true }));
          } catch (err) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });
    },
    // Saving a layout file should NOT reload the page mid-edit (the editor already shows it).
    handleHotUpdate(ctx) {
      if (/src[\\/]layout[\\/](wide|square)\.json$/.test(ctx.file)) return [];
    },
  };
}
