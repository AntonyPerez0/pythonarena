// Main-thread API for running Python.
// One run worker holds the Python interpreter (Pyodide) and runs test cases one after another. When
// a case runs past the time limit (an endless loop), the page kills the worker, starts a new one
// (from the files saved in Cache Storage, so it's quick) and carries on with the next case.
//
// A program may be a stranger's, so the worker is shut off from the network and from this site's saved
// data (src/engine/runner.ts), the page fetches Python's files for it (src/engine/files.ts), checks
// everything it says (src/engine/messages.ts), and never lets work that comes after a shared program
// run in the same worker (RunOptions.shared).
//
// No program runs before the visitor accepted the terms: runPython, which every run goes through, asks
// first (src/lib/agree.ts). Downloading and starting Python runs nobody's program, so it doesn't ask.
import { engineFiles, packageFile } from "./files";
import { CACHE_PREFIX, OLD_CACHE_PREFIX, downloadSize, engineManifest } from "./manifest";
import { MAX_TEXT, readMessage, type WorkerMessage } from "./messages";
import { startRunner, type Runner } from "./runner";
import { engineSupported } from "./support";
import type { EngineStatus, RunInput, RunResult, SourceFile, WindowFrame } from "./types";
import { DEFAULT_TIME_LIMIT_MS } from "../grader/limits";
import { NotAgreed, askToAgree } from "../lib/agree";

export type { EngineStatus, RunInput, RunResult, SourceFile, WindowEvent, WindowFrame, WindowResult, WindowSpec } from "./types";
export { engineSupported } from "./support";

export { DEFAULT_TIME_LIMIT_MS };
/** How long a new worker may take to start Python (from the cache) before a run is reported as failed. */
const STARTUP_LIMIT_MS = 60_000;

let status: EngineStatus = { state: "idle" };
const listeners = new Set<() => void>();

function setStatus(s: EngineStatus) {
  status = s;
  listeners.forEach((l) => l());
}

export function getEngineStatus() {
  return status;
}

export function subscribeEngine(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const engineBase = () => new URL(import.meta.env.BASE_URL + "engine/", location.origin).href;

/**
 * Whether the learner is on mobile data: "yes" when the browser reports a cellular or
 * data-saving connection (Chrome on Android does), "no" when it reports another connection,
 * and "unknown" when it can't tell (Safari and Firefox don't report the connection type).
 */
export function mobileData(): "yes" | "no" | "unknown" {
  const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean; effectiveType?: string } }).connection;
  if (!c) return "unknown";
  if (c.saveData === true || c.type === "cellular" || c.effectiveType === "2g" || c.effectiveType === "slow-2g") return "yes";
  return "no";
}

/** A phone or tablet (a touch screen as the main pointer), where "unknown" may well mean mobile data. */
const touchDevice = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Megabytes the one-time engine download costs. */
export function downloadMegabytes(): number {
  const m = engineManifest();
  const total = m.order.reduce((a, f) => a + downloadSize(m, f), 0);
  return Math.round(total / 1e5) / 10;
}

/** Whether this version of the engine is already saved in the browser, so loading it costs no data. */
export async function engineCached(): Promise<boolean> {
  try {
    const m = engineManifest();
    if (!(await caches.keys()).includes(CACHE_PREFIX + m.version)) return false;
    const cache = await caches.open(CACHE_PREFIX + m.version);
    const keys = new Set((await cache.keys()).map((r) => r.url));
    return m.order.every((f) => keys.has(engineBase() + f));
  } catch {
    return false;
  }
}

/**
 * Whether to start the download without asking: not when it could cost the learner mobile data,
 * unless they said it may or the engine is already saved on this device.
 */
export async function mayAutoDownload(allowOnMobileData: boolean): Promise<boolean> {
  if (!engineSupported()) return false;
  const data = mobileData();
  if (allowOnMobileData || data === "no" || (data === "unknown" && !touchDevice())) return true;
  return engineCached();
}

// ---------------------------------------------------------------- the worker

/** One worker: its `runner` once it is up, and `stop`, which ends it at any time. */
type Slot = { runner: Runner | null; stop: AbortController; ready: Promise<void>; sharedBy: string | null };
let current: Slot | null = null;

function startWorker(first: boolean): Slot {
  const m = engineManifest();
  const slot: Slot = { runner: null, stop: new AbortController(), ready: Promise.resolve(), sharedBy: null };
  const loading = (loaded: number, total: number, stage: "download" | "cache" | "start") => {
    if (first && current === slot && status.state !== "error") setStatus({ state: "loading", loaded, total, stage });
  };
  const start = async () => {
    const [files, runner] = await Promise.all([engineFiles(engineBase(), m, (p) => loading(p.loaded, p.total, p.stage)), startRunner(slot.stop.signal)]);
    slot.stop.signal.throwIfAborted();
    slot.runner = runner;
    loading(1, 1, "start");
    await new Promise<void>((resolve, reject) => {
      runner.onMessage = (raw) => {
        const msg = readMessage(raw);
        if (msg?.type === "ready") resolve();
        else if (msg?.type === "fatal") reject(new Error(msg.message));
      };
      runner.onError = (message) => reject(new Error(message || "the Python engine stopped unexpectedly"));
      const packages = Object.fromEntries(Object.entries(m.packages ?? {}).map(([name, p]) => [name, p.file]));
      runner.post({ type: "init", files, packages }, Object.values(files));
    });
    if (current === slot && status.state !== "ready") setStatus({ state: "ready" });
  };
  slot.ready = start();
  slot.ready.catch((err) => {
    if (current === slot) {
      current = null;
      slot.stop.abort();
      setStatus({ state: "error", message: err instanceof Error ? err.message : String(err) });
    }
  });
  return slot;
}

/** Start downloading and starting the engine (no-op if already started or ready). */
export function ensureEngine() {
  if (!engineSupported()) {
    setStatus({ state: "error", message: "unsupported browser" });
    return;
  }
  if (current) return;
  setStatus({ state: "loading", loaded: 0, total: 1, stage: "download" });
  current = startWorker(true);
}

/** Resolves once the engine is ready, or rejects with its error. */
export function engineReady(): Promise<void> {
  ensureEngine();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (status.state === "ready" && current) {
        off();
        current.ready.then(resolve, reject);
      } else if (status.state === "error") {
        off();
        reject(new Error(status.message));
      }
    };
    const off = subscribeEngine(check);
    check();
  });
}

const failed = (message: string): RunResult => ({ stdout: "", stderr: "", output: "", exitCode: null, timedOut: false, truncated: false, ms: 0, files: {}, callStart: null, callError: false, loadInput: false, callValue: null, internalError: message });

/** Replaces the worker (after a timeout, a crash or a shared program): the new one starts Python from the cache. */
function replaceWorker() {
  current?.stop.abort();
  current = startWorker(false);
}

/** What a caller hears while cases run: a package downloading for the program (pygame), and each frame a pygame window shows. */
export type RunListeners = {
  onPackage?: (p: { name: string; loaded: number; total: number; done?: boolean }) => void;
  onFrame?: (caseIndex: number, frame: WindowFrame) => void;
};

/**
 * Runs cases from `first` on in the current worker. Resolves with the index of the next case still
 * to run: after a timeout the worker is killed and the caller continues in a new one.
 */
function runBatch(files: SourceFile[], main: string, cases: RunInput[], first: number, timeLimitMs: number, results: RunResult[], listeners: RunListeners): Promise<number> {
  return new Promise((resolve) => {
    const slot = current!;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The case that is running, -1 before the first. It only ever goes up: a program can send messages too.
    let index = -1;
    let asked = false;
    let started = 0;
    const askedAt = performance.now();
    let workerStartMs: number | undefined;
    // What the running case printed so far: each stream, and both in the order they came.
    const partial = { stdout: "", stderr: "", output: "" };
    let done = false;
    const finish = (next: number, kill: boolean) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      if (slot.runner) {
        slot.runner.onMessage = () => {};
        slot.runner.onError = () => {};
      }
      if (kill) replaceWorker();
      resolve(next);
    };
    const arm = (ms: number, onTimeout: () => void) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(onTimeout, ms);
    };
    /** The program needs a package (pygame): the page gets it, and hands it over. */
    const getPackage = (name: string) => {
      // A download isn't the program running: the startup limit starts again with each piece.
      const wait = () =>
        arm(STARTUP_LIMIT_MS, () => {
          results[first] = failed(`${name} took too long to download`);
          finish(cases.length, true);
        });
      wait();
      packageFile(engineBase(), engineManifest(), name, (p) => {
        if (done) return;
        wait();
        listeners.onPackage?.({ name, ...p });
      }).then(
        (data) => {
          if (done) return;
          wait();
          slot.runner?.post({ type: "package", data }, [data]);
        },
        (err) => {
          results[first] = failed(err instanceof Error ? err.message : String(err));
          finish(cases.length, true);
        },
      );
    };
    const onMessage = (m: WorkerMessage) => {
      if (m.type === "start") {
        if (m.index !== (index < 0 ? first : index + 1) || m.index >= cases.length) return;
        index = m.index;
        started = performance.now();
        partial.stdout = partial.stderr = partial.output = "";
        if (index === first) workerStartMs = started - askedAt;
        arm(timeLimitMs, () => {
          // What the program printed before it was stopped is kept, so the learner can see where it got stuck.
          results[index] = { ...partial, exitCode: null, timedOut: true, truncated: false, ms: performance.now() - started, files: {}, callStart: null, callError: false, loadInput: false, callValue: null, workerStartMs: index === first ? workerStartMs : undefined };
          finish(index + 1, true);
        });
      } else if (m.type === "need") {
        if (index >= 0 || asked) return;
        asked = true;
        getPackage(m.name);
      } else if (m.type === "frame") {
        if (m.index === index) listeners.onFrame?.(index, m.frame);
      } else if (m.type === "output") {
        if (m.index === index)
          for (const c of m.chunks) {
            if (partial.output.length + c.text.length > MAX_TEXT) break;
            partial[c.stream] += c.text;
            partial.output += c.text;
          }
      } else if (m.type === "result") {
        if (m.index === index) results[index] = index === first ? { ...m.result, workerStartMs } : m.result;
      } else if (m.type === "done") {
        finish(cases.length, false);
      } else if (m.type === "fatal") {
        results[Math.max(index, first)] = failed(m.message);
        finish(Math.max(index, first) + 1, true);
      }
    };
    const onError = (message: string) => {
      // Python ran out of memory or the WebAssembly stack overflowed: this case fails, the rest go on in a new worker.
      results[Math.max(index, first)] = failed(message || "the Python engine stopped unexpectedly");
      finish(Math.max(index, first) + 1, true);
    };
    arm(STARTUP_LIMIT_MS, () => {
      results[first] = failed("the Python engine took too long to start");
      finish(cases.length, true);
    });
    slot.ready.then(
      () => {
        if (done) return;
        const runner = slot.runner!;
        runner.onMessage = (raw) => {
          const m = readMessage(raw);
          if (m) onMessage(m);
        };
        runner.onError = onError;
        const plain = Object.fromEntries(files.map((f) => [f.path, f.text]));
        runner.post({ type: "run", files: plain, main, cases, first });
      },
      (err) => {
        results[first] = failed(err instanceof Error ? err.message : String(err));
        finish(cases.length, false);
      },
    );
  });
}

/** How long a worker that ran a shared program's window waits for the window's next run before it is replaced. */
const SHARED_WINDOW_IDLE_MS = 5_000;
let sharedIdle: ReturnType<typeof setTimeout> | undefined;

/** A program that names Pyodide's bridge to JavaScript. The learner may have pasted it, and it can change its worker, so it is treated as a shared one. */
const USES_JS = /\b(?:js|pyodide|pyodide_js|_pyodide\w*)\b/;

/** Replaces the worker if a shared program ran in it, so nothing it left behind stays: no timer, no changed Python. */
function dropShared() {
  clearTimeout(sharedIdle);
  if (current?.sharedBy) replaceWorker();
}

export type RunOptions = {
  main?: string;
  timeLimitMs?: number;
  /**
   * Set for a program someone else wrote (opened from a link): a name for it. Its worker is replaced
   * after it, so nothing else ever runs there. Only runs with the same name share a worker (a pygame
   * window runs its program again every second).
   */
  shared?: string | null;
} & RunListeners;

let queue: Promise<unknown> = Promise.resolve();

/**
 * Run a program once per input (in order), killing any case that runs past timeLimitMs. `main` is
 * the file Python starts (main.py); the other files are modules it can import. Rejects with NotAgreed,
 * having run nothing, when the visitor is asked to accept the terms and doesn't.
 */
export async function runPython(files: SourceFile[], inputs: RunInput[], opts: RunOptions = {}): Promise<RunResult[]> {
  if (!(await askToAgree())) throw new NotAgreed();
  const shared = opts.shared ?? (files.some((f) => USES_JS.test(f.text)) ? "uses js" : null);
  const job = queue.then(async () => {
    if (current?.sharedBy && current.sharedBy !== shared) dropShared();
    clearTimeout(sharedIdle);
    try {
      await engineReady();
    } catch (e) {
      return (inputs.length ? inputs : [{}]).map(() => failed(e instanceof Error ? e.message : String(e)));
    }
    const cases = inputs.length ? inputs : [{}];
    const results: RunResult[] = [];
    let next = 0;
    while (next < cases.length) {
      if (!current) replaceWorker();
      current!.sharedBy ??= shared;
      next = await runBatch(files, opts.main ?? "main.py", cases, next, opts.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS, results, opts);
    }
    if (shared) {
      if (cases.some((c) => c.window)) sharedIdle = setTimeout(dropShared, SHARED_WINDOW_IDLE_MS);
      else dropShared();
    }
    for (let i = 0; i < cases.length; i++) results[i] ??= failed("this case was not run");
    return results;
  });
  queue = job.catch(() => {});
  return job;
}

export async function clearEngineCache() {
  for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX) || k.startsWith(OLD_CACHE_PREFIX)) await caches.delete(k);
}
