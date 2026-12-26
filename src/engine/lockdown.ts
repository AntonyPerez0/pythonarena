// What a program may find in the run worker. Pyodide gives Python the worker's own globals (`import js`),
// and a program can come from a stranger's share link, so before any program runs everything not on the
// list below is removed from the worker: every way to reach the network, this site's saved data, or
// another worker, including ones browsers add later.
//
// This is the second wall. The first is where the worker lives (src/engine/runner.ts): a sandboxed frame
// with no origin and a policy that refuses every connection, which the browser enforces.

/** The language itself, and what Pyodide and Python's standard library use. None of it reaches outside the worker. */
const KEEP = new Set(
  `Object Function Array Number Boolean String Symbol BigInt Date Promise RegExp Math JSON Intl Atomics Reflect Proxy Iterator Temporal
  Map Set WeakMap WeakSet WeakRef FinalizationRegistry DisposableStack AsyncDisposableStack
  ArrayBuffer SharedArrayBuffer DataView Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array BigInt64Array BigUint64Array Float16Array Float32Array Float64Array
  Error AggregateError EvalError RangeError ReferenceError SyntaxError TypeError URIError SuppressedError InternalError
  globalThis Infinity NaN undefined parseFloat parseInt isFinite isNaN decodeURI decodeURIComponent encodeURI encodeURIComponent escape unescape
  WebAssembly self location console performance crypto
  setTimeout clearTimeout setInterval clearInterval queueMicrotask structuredClone reportError atob btoa
  TextEncoder TextDecoder URL URLSearchParams AbortController AbortSignal DOMException
  Event EventTarget ErrorEvent MessageEvent PromiseRejectionEvent MessageChannel MessagePort`.split(/\s+/),
);

/** Removed like everything else that isn't on the list; if one of these can't be, the worker must not run programs. */
const MUST_GO = ["fetch", "XMLHttpRequest", "WebSocket", "WebSocketStream", "WebTransport", "EventSource", "Worker", "SharedWorker", "importScripts", "caches", "indexedDB", "BroadcastChannel", "navigator", "FontFace", "fonts", "Request", "Response", "eval"];

/** Removes every global that isn't on the list, wherever on the scope's prototype chain it lives. */
export function lockDown(scope: object): void {
  // A few plain facts Pyodide and Python read; the real navigator has storage, locks, service workers and more.
  const { userAgent = "", language = "", platform = "" } = (scope as { navigator?: Partial<Navigator> }).navigator ?? {};
  for (let o = scope; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    // Every object's events (a MessagePort's too) come from here; it holds nothing else.
    if (typeof EventTarget === "function" && o === EventTarget.prototype) continue;
    for (const name of Object.getOwnPropertyNames(o)) if (!KEEP.has(name)) Reflect.deleteProperty(o, name);
  }
  const left = MUST_GO.filter((name) => name in scope);
  if (left.length) throw new Error(`this browser didn't let go of ${left.join(", ")}`);
  if (typeof URL === "function") {
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
  }
  Object.defineProperty(scope, "navigator", { value: Object.freeze({ userAgent, language, platform }), configurable: true });
}
