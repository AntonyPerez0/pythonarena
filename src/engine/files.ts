// The engine's files, on the page's side: downloaded once, checked, kept in Cache Storage and handed to
// the run worker as bytes. The worker runs learners' and strangers' programs, so it never downloads or
// saves anything itself (src/engine/lockdown.ts).
//
// Every file is checked against the SHA-256 in the page's own JavaScript each time it is read, so a
// saved copy that something changed is thrown away and downloaded again, never run.
import { CACHE_PREFIX, OLD_CACHE_PREFIX, downloadSize, type Manifest } from "./manifest.ts";

const CONTENT_TYPES: Record<string, string> = { wasm: "application/wasm", mjs: "text/javascript", json: "application/json", zip: "application/zip", whl: "application/zip" };
const typeOf = (name: string) => CONTENT_TYPES[name.split(".").pop() ?? ""] ?? "application/octet-stream";

/** Whether these are the bytes the build published under this name. */
export async function isGenuine(m: Manifest, name: string, data: BufferSource): Promise<boolean> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") === m.sha256[name];
}

/** A file's saved copy, or null when there is none (or it isn't what the build published: then it's deleted). */
async function readSaved(cache: Cache, base: string, m: Manifest, name: string): Promise<ArrayBuffer | null> {
  const hit = await cache.match(base + name);
  if (!hit) return null;
  const data = await hit.arrayBuffer();
  if (await isGenuine(m, name, data)) return data;
  await cache.delete(base + name);
  return null;
}

/** Reads a response's body to the end, reporting each chunk's size. */
async function readAll(res: Response, onChunk: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onChunk(value.length);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

/** Downloads a file (its .gz copy when there is one), checks it and saves it. */
async function download(cache: Cache, base: string, m: Manifest, name: string, onChunk: (n: number) => void): Promise<ArrayBuffer> {
  const gz = m.gzip[name] != null && typeof DecompressionStream === "function";
  const res = await fetch(base + name + (gz ? ".gz" : ""), { cache: "no-cache" });
  if (!res.ok) throw new Error(`couldn't download ${name} (HTTP ${res.status})`);
  let body = await readAll(res, onChunk);
  // Some servers unpack a .gz file on the way already (Content-Encoding: gzip); then it's the file itself.
  if (gz && body[0] === 0x1f && body[1] === 0x8b) body = new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  if (body.length !== m.files[name]) throw new Error(`${name} arrived incomplete (${body.length} of ${m.files[name]} bytes)`);
  // An update of the site can replace the engine while an older page is still open.
  if (!(await isGenuine(m, name, body))) throw new Error(`${name} isn't the file this page expects; reload the page`);
  await cache.put(base + name, new Response(body, { headers: { "Content-Type": typeOf(name), "Content-Length": String(body.length) } }));
  return body.buffer;
}

/**
 * Copies the packages (pygame-ce) that an older version of the engine had saved, because a program
 * imported them, into this version's cache, so they still work offline once tidy() deletes the older
 * caches. Only an unchanged wheel is copied: the same file name, which carries its version and platform,
 * and the same bytes. A new wheel is downloaded when a program imports it (packageFile), as for a learner
 * who never ran it: the download the page asks about on mobile data is the engine alone.
 */
async function keepPackages(base: string, m: Manifest, cache: Cache) {
  for (const key of await caches.keys()) {
    if (!key.startsWith(CACHE_PREFIX) || key === CACHE_PREFIX + m.version) continue;
    const old = await caches.open(key);
    for (const pkg of Object.values(m.packages ?? {})) {
      if (await cache.match(base + pkg.file)) continue;
      const wheel = await readSaved(old, base, m, pkg.file);
      if (wheel) await cache.put(base + pkg.file, new Response(wheel, { headers: { "Content-Type": "application/zip", "Content-Length": String(wheel.byteLength) } }));
    }
  }
}

/** Deletes older versions of the engine, and whatever is under the old prefix, unread. */
async function tidy(m: Manifest) {
  for (const key of await caches.keys()) if (key.startsWith(OLD_CACHE_PREFIX) || (key.startsWith(CACHE_PREFIX) && key !== CACHE_PREFIX + m.version)) await caches.delete(key);
}

export type Progress = { loaded: number; total: number; stage: "download" | "cache" };

/** Everything Python needs to start, from Cache Storage; what isn't saved yet is downloaded, with progress. */
export async function engineFiles(base: string, m: Manifest, onProgress: (p: Progress) => void): Promise<Record<string, ArrayBuffer>> {
  const cache = await caches.open(CACHE_PREFIX + m.version);
  const saved = await Promise.all(m.order.map(async (name) => [name, await readSaved(cache, base, m, name)] as const));
  const missing = saved.flatMap(([name, data]) => (data ? [] : [name]));
  const files = Object.fromEntries(saved.flatMap(([name, data]) => (data ? [[name, data]] : [])));
  const total = missing.reduce((a, f) => a + downloadSize(m, f), 0);
  let loaded = 0;
  onProgress({ loaded, total: Math.max(total, 1), stage: missing.length ? "download" : "cache" });
  for (const name of missing) {
    files[name] = await download(cache, base, m, name, (n) => {
      loaded += n;
      onProgress({ loaded, total, stage: "download" });
    });
  }
  // Kept packages are only for offline use: one that can't be copied is downloaded when a program
  // imports it, and never stops Python from starting.
  await keepPackages(base, m, cache).catch(() => {});
  await tidy(m);
  return files;
}

/** A package's wheel (pygame-ce), downloaded the first time a program imports it. onProgress isn't called for a saved one. */
export async function packageFile(base: string, m: Manifest, name: string, onProgress: (p: { loaded: number; total: number; done?: boolean }) => void): Promise<ArrayBuffer> {
  const pkg = m.packages && Object.hasOwn(m.packages, name) ? m.packages[name] : null;
  if (!pkg) throw new Error(`${name} isn't part of this version of the engine`);
  const cache = await caches.open(CACHE_PREFIX + m.version);
  const saved = await readSaved(cache, base, m, pkg.file);
  if (saved) return saved;
  const total = downloadSize(m, pkg.file);
  let loaded = 0;
  onProgress({ loaded, total });
  const data = await download(cache, base, m, pkg.file, (n) => onProgress({ loaded: (loaded += n), total }));
  onProgress({ loaded: total, total, done: true });
  return data;
}
