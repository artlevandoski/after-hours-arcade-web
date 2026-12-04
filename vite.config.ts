import { defineConfig } from "vite";
import { layoutSavePlugin } from "./vite-plugins/layoutSave";

export default defineConfig({
  // Relative paths so the built game works from any folder or host (Cloudflare Pages, itch.io, etc.)
  base: "./",
  plugins: [layoutSavePlugin()],
  server: {
    port: 5173,
    open: true,
  },
  build: {
    chunkSizeWarningLimit: 2000, // Phaser itself is ~1.5 MB
  },
});
