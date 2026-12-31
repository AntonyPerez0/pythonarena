// Tests of what the run worker removes from itself before a program runs (src/engine/lockdown.ts), on a
// stand-in for a worker's globals; scripts/e2e.mjs tests the real one. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { lockDown } from "../src/engine/lockdown.ts";

/** Globals laid out as in a worker: some on the scope itself, most on its prototypes. */
function scope() {
  class WorkerGlobalScope extends EventTarget {
    get navigator() {
      return { userAgent: "UA", language: "en", platform: "P", storage: {}, locks: {} };
    }
    get caches() {
      return {};
    }
    fetch() {}
    importScripts() {}
  }
  class DedicatedWorkerGlobalScope extends WorkerGlobalScope {
    postMessage() {}
  }
  const s = new DedicatedWorkerGlobalScope();
  for (const name of ["XMLHttpRequest", "WebSocket", "Worker", "Response", "eval", "SomethingNew2030", "Array", "JSON", "WebAssembly"]) Object.defineProperty(s, name, { value: () => name, configurable: true });
  return s;
}

test("only what is on the list stays, on the scope and on its prototypes", () => {
  const s = scope();
  lockDown(s);
  for (const name of ["fetch", "caches", "importScripts", "postMessage", "XMLHttpRequest", "WebSocket", "Worker", "Response", "eval", "SomethingNew2030"]) assert.ok(!(name in s), name);
  for (const name of ["Array", "JSON", "WebAssembly", "addEventListener"]) assert.ok(name in s, name);
});

test("navigator is only a few facts", () => {
  const s = scope();
  lockDown(s);
  assert.deepEqual({ ...s.navigator }, { userAgent: "UA", language: "en", platform: "P" });
  assert.ok(Object.isFrozen(s.navigator));
});

test("a worker that can't let go of the network or the storage doesn't run programs", () => {
  const s = scope();
  Object.defineProperty(s, "indexedDB", { value: {}, configurable: false });
  assert.throws(() => lockDown(s), /didn't let go of indexedDB/);
});
