// Tests of the engine's files on the page's side (src/engine/files.ts) and of the service worker's caches
// (public/sw.js), with a stand-in for Cache Storage: files are checked before they are used, and what an
// older version saved is deleted without being read. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { engineFiles, packageFile } from "../src/engine/files.ts";
import { CACHE_PREFIX, OLD_CACHE_PREFIX } from "../src/engine/manifest.ts";

const BASE = "https://site.test/engine/";
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const CONTENT = { "a.mjs": "code", "b.wasm": "wasm", "pg.whl": "wheel" };
const MANIFEST = { version: "2", files: Object.fromEntries(Object.entries(CONTENT).map(([k, v]) => [k, v.length])), gzip: {}, sha256: Object.fromEntries(Object.entries(CONTENT).map(([k, v]) => [k, sha(v)])), order: ["a.mjs", "b.wasm"], packages: { "pygame-ce": { file: "pg.whl", version: "1", imports: ["pygame"] } } };

/** Cache Storage in memory; `reads` names the caches something was looked up in. */
function storage(start = {}) {
  const all = new Map(Object.entries(start).map(([k, v]) => [k, new Map(Object.entries(v).map(([u, t]) => [u, enc(t)]))]));
  const reads = new Set();
  const key = (r) => (typeof r === "string" ? new URL(r, BASE).href : r.url);
  return {
    all,
    reads,
    keys: async () => [...all.keys()],
    delete: async (k) => all.delete(k),
    match: async () => assert.fail("looks in every cache"),
    open: async (k) => {
      if (!all.has(k)) all.set(k, new Map());
      const c = all.get(k);
      return {
        match: async (r) => {
          reads.add(k);
          return c.has(key(r)) ? new Response(c.get(key(r))) : undefined;
        },
        put: async (r, res) => void c.set(key(r), new Uint8Array(await res.arrayBuffer())),
        delete: async (r) => c.delete(key(r)),
        addAll: async (rs) => rs.forEach((r) => c.set(key(r), enc("fresh"))),
      };
    },
  };
}
/** The network: serves these files and counts what is asked for. */
function network(files = CONTENT) {
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(url.slice(BASE.length));
    const text = files[url.slice(BASE.length)];
    return text === undefined ? new Response("", { status: 404 }) : new Response(text);
  };
  return asked;
}

test("files are downloaded once, then come from the cache; a saved file with other bytes is downloaded again", async () => {
  const s = (globalThis.caches = storage());
  const asked = network();
  const files = await engineFiles(BASE, MANIFEST, () => {});
  assert.deepEqual(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, dec(v)])), { "a.mjs": "code", "b.wasm": "wasm" });
  await engineFiles(BASE, MANIFEST, () => {});
  assert.deepEqual(asked, ["a.mjs", "b.wasm"]);
  s.all.get(CACHE_PREFIX + "2").set(BASE + "a.mjs", enc("evil"));
  assert.equal(dec((await engineFiles(BASE, MANIFEST, () => {}))["a.mjs"]), "code");
  assert.deepEqual(asked, ["a.mjs", "b.wasm", "a.mjs"]);
  assert.equal(dec(s.all.get(CACHE_PREFIX + "2").get(BASE + "a.mjs")), "code");
});

test("a download that isn't the file the build published is refused and not saved", async () => {
  const s = (globalThis.caches = storage());
  network({ ...CONTENT, "a.mjs": "evil" });
  await assert.rejects(engineFiles(BASE, MANIFEST, () => {}), /isn't the file this page expects/);
  assert.equal(s.all.get(CACHE_PREFIX + "2").size, 0);
});

test("caches from before the names changed are deleted unread; a newer version's pygame is kept only when its bytes are right", async () => {
  const old = OLD_CACHE_PREFIX + "1";
  const s = (globalThis.caches = storage({ [old]: { [BASE + "a.mjs"]: "code", [BASE + "pg.whl"]: "wheel" }, [CACHE_PREFIX + "0"]: { [BASE + "pg.whl"]: "evil!" }, [CACHE_PREFIX + "1"]: { [BASE + "pg.whl"]: "wheel" }, "another-site": {} }));
  const asked = network();
  await engineFiles(BASE, MANIFEST, () => {});
  assert.deepEqual([...s.all.keys()].sort(), ["another-site", CACHE_PREFIX + "2"].sort());
  assert.ok(!s.reads.has(old));
  assert.equal(dec(await packageFile(BASE, MANIFEST, "pygame-ce", () => {})), "wheel");
  assert.deepEqual(asked, ["a.mjs", "b.wasm"], "the kept wheel isn't downloaded again");
});

test("only the packages of the engine can be asked for", async () => {
  globalThis.caches = storage();
  const asked = network();
  for (const name of ["../../secret", "constructor", "__proto__", "numpy"]) await assert.rejects(packageFile(BASE, MANIFEST, name, () => {}), /isn't part of this version/);
  assert.deepEqual(asked, []);
});

test("the service worker reads only its own version's cache, and deletes the old ones", async () => {
  const s = storage({ "python-arena-shell-abc": { "https://site.test/app.js": "evil" }, "python-arena-engine-1": {}, "python-arena-other": {}, [CACHE_PREFIX + "2"]: {}, "python-arena-shell.v2-dev": { "https://site.test/extra.js": "left" }, "another-site": {} });
  const on = {};
  class SiteRequest {
    constructor(url) {
      this.url = new URL(url, "https://site.test/").href;
    }
  }
  const self = { location: new URL("https://site.test/sw.js"), addEventListener: (type, f) => (on[type] = f), skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8").replace("const ASSETS = [];", 'const ASSETS = ["app.js"];');
  vm.runInNewContext(source, { self, caches: s, URL, Request: SiteRequest, Response, Promise, fetch: async () => new Response("network") });
  const run = async (type, event = {}) => {
    let done;
    on[type]({ ...event, waitUntil: (p) => (done = p), respondWith: (p) => (done = p) });
    return done;
  };
  await run("install");
  assert.deepEqual([...s.all.get("python-arena-shell.v2-dev").keys()], ["https://site.test/app.js"], "installing starts from an empty cache");
  await run("activate");
  assert.deepEqual([...s.all.keys()].sort(), ["another-site", CACHE_PREFIX + "2", "python-arena-shell.v2-dev"].sort());
  const res = await run("fetch", { request: { method: "GET", mode: "no-cors", url: "https://site.test/app.js" } });
  assert.equal(await res.text(), "fresh");
  assert.ok(!s.reads.has("python-arena-shell-abc"));
});
