// Keeps Python Arena working offline once visited. The build (scripts/finish-build.mjs) fills in
// VERSION and ASSETS. Python itself (public/engine) is not handled here: the page keeps its own
// copy in Cache Storage (src/engine/files.ts).
const VERSION = "dev";
const ASSETS = [];
const BASE = new URL("./", self.location).pathname;
// The names changed in December 2026 (they were python-arena-shell- and python-arena-engine-): a program
// could write to the old ones, so what is there is deleted without being read. Only this version's own
// cache is ever read below, never "any cache" (caches.match).
const CACHE = "python-arena-shell.v2-" + VERSION;
const ENGINE = "python-arena-engine.v2-";
const saved = (request, options) => caches.open(CACHE).then((cache) => cache.match(request, options));

self.addEventListener("install", (event) => {
  // Each file is checked with the server (cache: "no-cache"), not taken from the browser's HTTP cache:
  // GitHub Pages lets the browser keep a file for 10 minutes, and a page kept from before a deploy
  // names scripts that are gone once activate deletes the old cache. A file the browser already has
  // from this deploy costs only a "not modified" answer.
  event.waitUntil(
    caches
      .delete(CACHE)
      .then(() => caches.open(CACHE))
      .then((cache) => cache.addAll(ASSETS.map((a) => new Request(BASE + a, { cache: "no-cache" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("python-arena-") && k !== CACHE && !k.startsWith(ENGINE)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  if (url.pathname.startsWith(BASE + "engine/")) return;
  // The Pro Track's zips are for a computer: downloaded from the network, never saved here.
  if (/^pro\/[^/]+\.zip$/.test(url.pathname.slice(BASE.length))) return;

  if (request.mode === "navigate") {
    // Pages: the network first (fresh content: checked with the server, as in install), the saved copy when offline.
    event.respondWith(
      fetch(request, { cache: "no-cache" })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(
          async () =>
            (await saved(url.pathname, { ignoreSearch: true })) ||
            // Pages are saved at their folder address (/learn/printing/); links may leave off the slash.
            (!url.pathname.endsWith("/") && (await saved(url.pathname + "/", { ignoreSearch: true }))) ||
            (await saved(BASE)) ||
            Response.error(),
        ),
    );
    return;
  }

  // Built files have content hashes in their names, so a saved copy never goes stale.
  event.respondWith(
    saved(request, { ignoreSearch: true }).then(
      (hit) =>
        hit ||
        fetch(request).then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy));
          }
          return res;
        }),
    ),
  );
});
