import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import proTrack from "./scripts/pro-track/vite-plugin.mjs";
import { FRAME_SCRIPT } from "./src/engine/frame.ts";

/**
 * A Content-Security-Policy in every built page (scripts/prerender.mjs makes them all from this one): the
 * browser refuses scripts, styles, images and requests from anywhere but this site. A meta tag, because
 * GitHub Pages sets no headers. Not on the dev server, whose pages have scripts of its own.
 *
 * The frame the run worker lives in (src/engine/runner.ts) and a worker started from a blob: address are
 * under this policy too, and need three things from it: blob: to start and to load Pyodide,
 * 'wasm-unsafe-eval' to compile WebAssembly, and the hash of the frame's one script. Pyodide doesn't need
 * 'unsafe-eval' (src/engine/run.worker.ts, loadPackage), so no text becomes JavaScript anywhere here.
 */
function contentSecurityPolicy(): Plugin {
  const hash = (script: string) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => hash(m[1]));
        const policy = [
          "default-src 'self'",
          ["script-src 'self' blob: 'wasm-unsafe-eval'", ...inline, hash(FRAME_SCRIPT)].join(" "),
          "worker-src 'self' blob:",
          "connect-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self' data:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
        ].join("; ");
        const charset = '<meta charset="UTF-8" />';
        if (!html.includes(charset)) throw new Error("content-security-policy: index.html has lost its charset tag");
        return html.replace(charset, () => `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}

// Pages live at real paths so each can be indexed. CI sets BASE_PATH to /<repo>/ when publishing
// to a github.io project page. Python itself (Pyodide) isn't bundled: the page downloads it
// from public/engine (scripts/copy-engine.mjs) and keeps it in Cache Storage.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
  // The engine's files, their sizes and their SHA-256, in the page's own JavaScript (src/engine/manifest.ts).
  define: { __ENGINE_MANIFEST__: readFileSync(resolve(import.meta.dirname, "public/engine/manifest.json"), "utf8") },
  plugins: [react(), proTrack(import.meta.dirname), contentSecurityPolicy()],
  // One plain script: Chrome can't start a module worker in a sandboxed frame (src/engine/runner.ts).
  worker: { format: "iife" },
  // The harness (src/engine/arena.py) is imported as text with ?raw.
  assetsInclude: [],
  build: {
    target: "es2022",
    // The lesson page's chunk holds the code editor (CodeMirror), about 530 kB before compression.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
      },
    },
  },
  server: { fs: { allow: ["."] } },
});
