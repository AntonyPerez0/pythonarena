/// <reference lib="webworker" />
// The run worker: starts Python from the files the page hands it and runs programs with
// src/engine/arena.py, one test case after another. The page ends this worker when a case runs past the
// time limit (an endless loop) and carries on in a new one, which starts in a second or two.
//
// The programs can be a stranger's (a Playground link), so this worker has nothing worth taking: it lives
// in a sandboxed frame without a network or this site's storage (src/engine/runner.ts), it removes what it
// doesn't need from itself before any program runs (src/engine/lockdown.ts), and it asks the page for the
// one file it may need later (pygame's wheel) by name.
import harness from "./arena.py?raw";
import pygameShim from "./arena_pygame.py?raw";
import { lockDown } from "./lockdown";
import type { RunInput, RunResult, WindowResult } from "./types";

declare const self: DedicatedWorkerGlobalScope;

type PyProxy = { toJs(o?: object): unknown; destroy(): void };
type Pyodide = {
  toPy(v: unknown): PyProxy;
  pyimport(name: string): { run: (spec: PyProxy, sink: (stream: string, text: string | PyProxy) => void, workdir: string) => PyProxy; uses_pygame: (files: PyProxy) => boolean };
  FS: { mkdirTree(p: string): void; writeFile(p: string, data: string): void };
  runPython(code: string): unknown;
  loadPackage(url: string, options?: object): Promise<unknown>;
};

let py: Pyodide | null = null;
let runner: ReturnType<Pyodide["pyimport"]>["run"] | null = null;
let usesPygame: ReturnType<Pyodide["pyimport"]>["uses_pygame"] | null = null;
let runs = 0;
/** The packages this version of the engine has (each one's wheel), and the ones loaded into Python so far. */
let packages: Record<string, string> = {};
const loaded = new Set<string>();

// Kept from before lockDown() removes them.
const send = self.postMessage.bind(self);
const FileResponse = Response;
const post = (m: unknown) => send(m);

/** Pyodide asks for its files by address. This one names no real site; the files are the page's (below). */
const NOWHERE = "https://engine.invalid/";

/**
 * Lets Pyodide "fetch" these files, and nothing else, while `job` runs. There is no real fetch behind it:
 * any other address is refused.
 */
async function withFiles<T>(files: Record<string, ArrayBuffer>, job: () => Promise<T>): Promise<T> {
  const byUrl = new Map(Object.entries(files).map(([name, data]) => [NOWHERE + name, data]));
  const serve = async (input: unknown) => {
    const url = String(input);
    const data = byUrl.get(url);
    if (!data) throw new TypeError(`${url} isn't one of the engine's files`);
    return new FileResponse(data, { headers: { "Content-Type": url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
  };
  Object.defineProperty(self, "fetch", { value: serve, configurable: true });
  try {
    return await job();
  } finally {
    Reflect.deleteProperty(self, "fetch");
  }
}

/** A module from its text. */
async function importText(data: BlobPart) {
  const href = URL.createObjectURL(new Blob([data], { type: "text/javascript" }));
  try {
    return await import(/* @vite-ignore */ href);
  } finally {
    URL.revokeObjectURL(href);
  }
}

async function start(files: Record<string, ArrayBuffer>) {
  // Pyodide tells an old-style worker, which it doesn't start in, by a working importScripts. In the
  // sandboxed frame this is one, but its import() is all Pyodide needs.
  Reflect.deleteProperty(WorkerGlobalScope.prototype, "importScripts");
  const loader = await importText(files["pyodide.mjs"]);
  const asm = await importText(files["pyodide.asm.mjs"]);
  const lockFileContents = JSON.parse(new TextDecoder().decode(files["pyodide-lock.json"]));
  py = await withFiles(
    files,
    async () =>
      (await loader.loadPyodide({
        indexURL: NOWHERE,
        packageBaseUrl: NOWHERE,
        lockFileContents,
        createPyodideModule: asm.default,
        // Nothing is printed outside a run; during a run, the harness takes the output.
        stdout: () => {},
        stderr: () => {},
        // UTF-8 mode, as the build's CPython runs (-X utf8): open() without an encoding says utf-8, not UTF-8.
        env: { HOME: "/home/pyodide", PYTHONHASHSEED: "random", PYTHONUTF8: "1" },
      })) as Pyodide,
  );
  py.FS.mkdirTree("/arena");
  py.FS.writeFile("/arena/arena.py", harness);
  py.FS.writeFile("/arena/arena_pygame.py", pygameShim);
  py.runPython("import sys\nsys.path.insert(0, '/arena')\nimport arena");
  const arena = py.pyimport("arena");
  runner = arena.run;
  usesPygame = arena.uses_pygame;
  // Nothing after this line can reach outside the worker, and no program has run before it.
  lockDown(self);
}

let arrived: ((data: ArrayBuffer) => void) | null = null;

/** Asks the page for a package's wheel. The page downloads it (or ends this worker when it can't). */
const askFor = (name: string) =>
  new Promise<ArrayBuffer>((resolve) => {
    arrived = resolve;
    post({ type: "need", name });
  });

/** Loads a package (pygame-ce) into Python, once per worker. */
async function loadPackage(name: string): Promise<void> {
  const file = packages[name];
  const wheel = await askFor(name);
  // SDL, inside pygame, comes with scraps of JavaScript for a page's canvas, sound and mouse cursor, which
  // Pyodide compiles with eval as it loads. The page's policy allows no eval, and there is no canvas here,
  // so each becomes a function that does nothing.
  Object.defineProperty(self, "eval", { value: () => () => 0, configurable: true });
  try {
    await withFiles({ [file]: wheel }, () => py!.loadPackage(NOWHERE + file, { messageCallback: () => {}, errorCallback: () => {} }));
  } finally {
    Reflect.deleteProperty(self, "eval");
  }
  loaded.add(name);
}

/** Loads the packages a program imports (pygame for `import pygame`) before it runs. */
async function packagesFor(files: Record<string, string>, cases: RunInput[]) {
  const proxy = py!.toPy(files);
  let pygame = false;
  try {
    pygame = !!usesPygame!(proxy) || cases.some((c) => c.window);
  } finally {
    proxy.destroy();
  }
  if (pygame && packages["pygame-ce"] && !loaded.has("pygame-ce")) await loadPackage("pygame-ce");
}

type Converted = { exit: number; truncated: boolean; files: Map<string, string | Uint8Array> | Record<string, string | Uint8Array>; callStart: number | null; callError: boolean; loadInput: boolean; callValue: "none" | "value" | null; window: WindowResult | null };
type FrameOut = { index: number; log: string; png: Uint8Array | null; title: string; ms: number; same?: boolean; again?: boolean };

/** Runs one case and reports its output as it comes (so a stopped run still shows what it printed). */
function runCase(index: number, files: Record<string, string>, main: string, c: RunInput): RunResult {
  const parts = { stdout: "", stderr: "", output: "" };
  let pending: { stream: string; text: string }[] = [];
  const flush = () => {
    if (pending.length) post({ type: "output", index, chunks: pending });
    pending = [];
  };
  let lastPicture: Uint8Array | null = null;
  const sink = (stream: string, text: string | PyProxy) => {
    if (stream === "frame") {
      // A frame of a pygame window: what the program printed until now goes first, then the frame. A frame
      // marked "again" is the last one once more, with the picture it didn't get when it was shown.
      const f = (text as PyProxy).toJs({ dict_converter: Object.fromEntries }) as FrameOut;
      if (f.png) lastPicture = f.png;
      flush();
      if (!f.again) post({ type: "frame", index, frame: { index: f.index, log: f.log, png: f.png, title: f.title, ms: f.ms, ...(f.same ? { same: true } : {}) } });
      return;
    }
    if (typeof text !== "string") return;
    parts[stream as "stdout" | "stderr"] += text;
    parts.output += text;
    pending.push({ stream, text });
    // The worker is busy until the program ends, so each piece goes out as it's printed: the last line before an
    // endless loop must reach the page, which keeps what the program printed when it stops it.
    flush();
  };
  // Keys left out rather than null: toPy turns null into a JsNull, not None.
  const spec = py!.toPy({ files, main, stdin: c.stdin ?? "", given: c.files ?? {}, args: c.args ?? [], ...(c.call != null ? { call: c.call } : {}), ...(c.window ? { window: c.window } : {}) });
  const started = performance.now();
  let r: Converted;
  try {
    const result = runner!(spec, sink, `/tmp/arena/run${++runs}`);
    r = result.toJs({ dict_converter: Object.fromEntries }) as Converted;
    result.destroy();
  } finally {
    spec.destroy();
  }
  flush();
  const ms = performance.now() - started;
  const left = r.files instanceof Map ? Object.fromEntries(r.files) : r.files;
  const win = r.window ? { ...(r.window instanceof Map ? Object.fromEntries(r.window) : r.window), png: lastPicture } : null;
  return { ...parts, exitCode: r.exit, timedOut: false, truncated: r.truncated, ms, files: left, callStart: r.callStart ?? null, callError: !!r.callError, loadInput: !!r.loadInput, callValue: r.callValue ?? null, window: win as WindowResult | null };
}

let ready: Promise<void> | null = null;

self.addEventListener("message", async (e: MessageEvent) => {
  // Only the page's own messages: a program can send this worker events it made up, and files it made up
  // would be imported as the worker's own code. For the same reason Python starts only once.
  if (!e.isTrusted) return;
  const m = e.data;
  if (m.type === "init" && !ready) {
    packages = m.packages;
    ready = start(m.files).then(
      () => post({ type: "ready" }),
      (err) => {
        post({ type: "fatal", message: err instanceof Error ? err.message : String(err) });
        throw err;
      },
    );
  } else if (m.type === "package") {
    arrived?.(m.data);
  } else if (m.type === "run") {
    try {
      await ready;
    } catch {
      return;
    }
    const cases = m.cases as RunInput[];
    try {
      await packagesFor(m.files, cases);
    } catch (err) {
      post({ type: "fatal", message: err instanceof Error ? err.message : String(err) });
      return;
    }
    for (let i = m.first as number; i < cases.length; i++) {
      post({ type: "start", index: i });
      try {
        const result = runCase(i, m.files, m.main, cases[i]);
        post({ type: "result", index: i, result });
      } catch (err) {
        // The harness itself failed (not the learner's program): the interpreter may be broken, so this worker stops.
        post({ type: "fatal", message: err instanceof Error ? err.message : String(err) });
        return;
      }
    }
    post({ type: "done" });
  }
});

// The page waits for this: it means that a worker started this way can run, and load Pyodide the way start() does.
importText("export {};").then(
  () => post({ type: "hello" }),
  (err) =>
    setTimeout(() => {
      throw err;
    }),
);
