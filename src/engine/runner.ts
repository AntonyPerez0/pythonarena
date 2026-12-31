// Starts the worker that runs programs (src/engine/run.worker.ts), shut off from everything else.
//
// The worker lives in a hidden sandboxed frame. The sandbox gives the frame, and the worker it starts, an
// origin of its own that matches nothing: this site's Cache Storage, IndexedDB, files and service worker
// don't exist there. The frame's policy (src/engine/frame.ts) refuses every connection, import() of an
// address included. The page passes in the worker's code and Pyodide's files, so nothing in there ever
// needs the network. The browser enforces all of this whatever a program does to the worker's JavaScript;
// the worker also removes what it doesn't need (src/engine/lockdown.ts).
//
// A browser that can't start a worker there (and the dev server, whose modules import each other by
// address) gets one started from a blob: address instead. That one is under the page's own policy
// (vite.config.ts), so the browser still refuses every other site, and lockdown.ts takes away the rest.
import workerUrl from "./run.worker.ts?worker&url";
import { FRAME_HTML } from "./frame";

/** A worker that is up: what it sends goes to onMessage, unchecked. */
export type Runner = { post(message: unknown, transfer?: Transferable[]): void; onMessage: (message: unknown) => void; onError: (message: string) => void };

/** How long the worker may take to say hello from the frame before the other way is tried. */
const HELLO_LIMIT_MS = 15_000;
/** Whether to use the frame. Given up only when it never worked on this page, so before any program has run. */
let sandboxed = !import.meta.env.DEV;
let worked = false;

const isHello = (m: unknown) => typeof m === "object" && m !== null && (m as { type?: unknown }).type === "hello";

/** Resolves when the worker says hello. `connect` starts it and returns how to send to it. */
function hello(connect: (runner: Runner) => Runner["post"], signal: AbortSignal, limitMs?: number): Promise<Runner> {
  return new Promise((resolve, reject) => {
    const timer = limitMs ? setTimeout(() => reject(new Error("the worker didn't start")), limitMs) : undefined;
    signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true });
    const runner: Runner = {
      post: () => {},
      onMessage: (m) => {
        if (!isHello(m)) return;
        clearTimeout(timer);
        runner.onMessage = () => {};
        resolve(runner);
      },
      onError: (message) => {
        clearTimeout(timer);
        reject(new Error(message || "the worker didn't start"));
      },
    };
    runner.post = connect(runner);
  });
}

let code: string | null = null;
/**
 * The worker's code, as the build made it (offline, the service worker has it). Kept for the next worker:
 * once the site is updated, an open page can't get its own version of it again.
 */
async function workerCode(): Promise<string> {
  if (code !== null) return code;
  const res = await fetch(workerUrl);
  if (!res.ok) throw new Error(`couldn't load the Python worker (HTTP ${res.status})`);
  return (code = await res.text());
}

async function inFrame(source: string, signal: AbortSignal): Promise<Runner> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.title = "Python";
  // On the page but out of sight: a browser may slow down a frame that isn't displayed.
  frame.style.cssText = "position:fixed;left:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
  frame.srcdoc = FRAME_HTML;
  // Taking the frame away ends its worker, even in the middle of an endless loop.
  signal.addEventListener("abort", () => frame.remove(), { once: true });
  const { port1, port2 } = new MessageChannel();
  try {
    return await hello(
      (runner) => {
        port1.onmessage = (e: MessageEvent) => ("error" in e.data ? runner.onError(String(e.data.error)) : runner.onMessage(e.data.data));
        // "*": the frame's origin has no name. Only the frame made here gets this.
        frame.onload = () => frame.contentWindow!.postMessage(source, "*", [port2]);
        document.body.append(frame);
        return (data, transfer = []) => port1.postMessage({ data, transfer }, transfer);
      },
      signal,
      HELLO_LIMIT_MS,
    );
  } catch (e) {
    frame.remove();
    throw e;
  }
}

function fromBlob(signal: AbortSignal): Promise<Runner> {
  const start = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL(workerUrl, location.href).href)};`], { type: "text/javascript" }));
  const worker = new Worker(start, { type: "module" });
  signal.addEventListener("abort", () => worker.terminate(), { once: true });
  return hello((runner) => {
    worker.onmessage = (e) => runner.onMessage(e.data);
    worker.onerror = (e) => runner.onError(e.message);
    return (data, transfer = []) => worker.postMessage(data, transfer);
  }, signal).finally(() => URL.revokeObjectURL(start));
}

/** A new worker, up and waiting for Pyodide's files. Aborting the signal ends it, at any time. */
export async function startRunner(signal: AbortSignal): Promise<Runner> {
  if (sandboxed) {
    const source = await workerCode();
    signal.throwIfAborted();
    try {
      const runner = await inFrame(source, signal);
      worked = true;
      return runner;
    } catch (e) {
      signal.throwIfAborted();
      if (worked) throw e;
      console.warn(`Python runs without its sandboxed frame: ${e instanceof Error ? e.message : e}`);
      sandboxed = false;
    }
  }
  return fromBlob(signal);
}
