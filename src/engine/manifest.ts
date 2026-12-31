// The engine's manifest (public/engine/manifest.json, written by scripts/copy-engine.mjs). The build puts it
// in the page's own JavaScript (vite.config.ts), so the page knows each file's SHA-256 without asking anyone.

export type Manifest = {
  /** Changes whenever any engine file changes; names the Cache Storage entry. */
  version: string;
  pyodide: string;
  /** The Python version Pyodide runs, such as 3.14.2. */
  python: string;
  /** Each file's size in bytes. */
  files: Record<string, number>;
  /** The size of each file's .gz copy, for the files that have one. */
  gzip: Record<string, number>;
  /** Each file's SHA-256 (hexadecimal). A file that doesn't match is never given to Python. */
  sha256: Record<string, string>;
  /** Every file Python needs to start, in download order. */
  order: string[];
  /** Packages a program can import (pygame-ce), downloaded the first time one does: the wheel's file and the imports that need it. */
  packages?: Record<string, { file: string; version: string; imports: string[] }>;
};

declare const __ENGINE_MANIFEST__: Manifest;
export const engineManifest = (): Manifest => __ENGINE_MANIFEST__;

/**
 * The engine's entries in Cache Storage start with this. Until December 2026 the prefix was
 * "python-arena-engine-", and a program could write there, so what is saved under that name is deleted
 * without being read (src/engine/files.ts, public/sw.js).
 */
export const CACHE_PREFIX = "python-arena-engine.v2-";
export const OLD_CACHE_PREFIX = "python-arena-engine-";

/** Bytes to download for one file (its .gz copy when there is one). */
export const downloadSize = (m: Manifest, name: string) => m.gzip[name] ?? m.files[name] ?? 0;
