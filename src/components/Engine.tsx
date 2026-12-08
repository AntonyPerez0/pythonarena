// The Python engine's status in the header, and the card that asks before downloading it.
import { useEffect, useState, useSyncExternalStore } from "react";
import { CircleCheck, Download, TriangleAlert } from "lucide-react";
import { downloadMegabytes, engineSupported, ensureEngine, getEngineStatus, mayAutoDownload, mobileData, subscribeEngine, type EngineStatus } from "../engine/client";
import { patchSettings, useStore } from "../state/store";

export function useEngineStatus(): EngineStatus {
  return useSyncExternalStore(subscribeEngine, getEngineStatus, getEngineStatus);
}

const percent = (s: Extract<EngineStatus, { state: "loading" }>) => Math.round((s.loaded / Math.max(s.total, 1)) * 100);

/** A small status pill: shown once the engine starts loading. */
export function EngineBadge() {
  const s = useEngineStatus();
  if (s.state === "idle") return null;
  if (s.state === "ready")
    return (
      <span className="pill pill-ready" title="Python (CPython, compiled to WebAssembly) is running in this browser">
        <span className="live-dot" aria-hidden="true" /> Python ready
      </span>
    );
  if (s.state === "error")
    return (
      <span className="pill pill-error" title={s.message}>
        <TriangleAlert className="icon" aria-hidden="true" /> Python engine error
      </span>
    );
  const p = s.stage === "start" ? 100 : percent(s);
  return (
    <span className="pill pill-loading">
      <span className="pill-bar" style={{ width: `${p}%` }} aria-hidden="true" />
      <span className="pill-text">{s.stage === "start" ? "Starting Python" : `Loading Python ${p}%`}</span>
    </span>
  );
}

/** Resolves once the page has loaded and the browser is idle, so working out whether to ask first (which may read the engine's file list) doesn't slow the page down. */
function afterLoad(): Promise<void> {
  return new Promise((resolve) => {
    const idle = () => ("requestIdleCallback" in window ? requestIdleCallback(() => resolve(), { timeout: 2000 }) : setTimeout(resolve, 200));
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
  });
}

/**
 * Marks the part of a page that runs Python (the editor, its answer boxes and its buttons): the
 * engine download starts the first time the learner focuses or presses something in it, not when the
 * page opens, so a visitor who only reads a lesson doesn't download Python (about 6 MB).
 */
export const ENGINE_INTENT = { "data-engine-intent": "" } as const;
const INTENT = "[data-engine-intent]";

/** Calls `start` once something in a part marked with ENGINE_INTENT is focused or pressed (at once if it already has the focus). */
function onFirstUse(start: () => void): () => void {
  const used = (e: Event) => {
    if (e.target instanceof Element && e.target.closest(INTENT)) {
      off();
      start();
    }
  };
  const off = () => {
    document.removeEventListener("focusin", used, true);
    document.removeEventListener("pointerdown", used, true);
  };
  if (document.activeElement?.closest(INTENT)) {
    start();
    return () => {};
  }
  document.addEventListener("focusin", used, true);
  document.addEventListener("pointerdown", used, true);
  return off;
}

/**
 * Starts the engine download when the learner first uses the editor (or presses Check or Run, which
 * start it anyway), when that can't cost mobile data (or the learner allowed it). Returns true while
 * the page should ask first instead.
 */
export function useEngineAutoload(): boolean {
  const allow = useStore((s) => s.settings.mobileData);
  const status = useEngineStatus();
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (status.state !== "idle") {
      setAsk(false);
      return;
    }
    let live = true;
    // Listening from the start, so an early press or focus isn't missed.
    const off = onFirstUse(() =>
      mayAutoDownload(allow).then((ok) => {
        if (live && ok) ensureEngine();
      }),
    );
    // Whether to show the question instead, worked out once the page has loaded.
    afterLoad()
      .then(() => mayAutoDownload(allow))
      .then((ok) => {
        if (live && !ok) setAsk(engineSupported());
      });
    return () => {
      live = false;
      off();
    };
  }, [allow, status.state]);
  return ask;
}

/** Starts the engine and moves focus to the Check button, since the pressed button goes away. */
function startAndFocusCheck() {
  ensureEngine();
  requestAnimationFrame(() => document.getElementById("check")?.focus());
}

/** Asks before the one-time download when the learner may be on mobile data. */
export function DownloadCard({ what, now = "read the lesson now", button = "Check" }: { what: string; now?: string; button?: string }) {
  const allow = useStore((s) => s.settings.mobileData);
  const [mb, setMb] = useState<number | null>(null);
  useEffect(() => {
    downloadMegabytes().then(setMb);
  }, []);
  const size = mb ? `${mb} MB` : "about 6 MB";
  const data = mobileData();
  return (
    <section className="card data-card" aria-labelledby="dl-h">
      <h2 id="dl-h" className="h3">
        <Download className="icon" aria-hidden="true" /> Download Python?
      </h2>
      <p>
        {what} needs Python itself (CPython, compiled to WebAssembly), which runs on your device: a one-time download of {size}. After that it's saved in this browser and works offline.
      </p>
      <p className="muted small">{data === "yes" ? "Your browser says you're on mobile data." : "Your browser can't tell whether you're on Wi-Fi or mobile data."} You can {now} and download on Wi-Fi later; pressing {button} also starts the download.</p>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={startAndFocusCheck}>
          Download now ({size})
        </button>
        <label className="inline-check small">
          <input type="checkbox" checked={allow} onChange={(e) => patchSettings({ mobileData: e.target.checked })} /> Always download without asking
        </label>
      </div>
    </section>
  );
}

/** Shown instead of the editor's buttons when this browser can't run the engine. */
export function UnsupportedCard() {
  return (
    <section className="card data-card" aria-labelledby="unsup-h">
      <h2 id="unsup-h" className="h3">
        <TriangleAlert className="icon" aria-hidden="true" /> This browser can't run Python
      </h2>
      <p>Python here needs WebAssembly, web workers and Cache Storage, which recent versions of Chrome, Edge, Firefox and Safari have. Updating the browser, or opening this page in another one, should fix it. You can still read every lesson here.</p>
    </section>
  );
}

export function EngineErrorCard({ message }: { message: string }) {
  return (
    <div className="banner banner-fail" role="alert">
      <span>Python couldn't start: {message}.</span>
      <button type="button" className="btn" onClick={startAndFocusCheck}>
        Try again
      </button>
    </div>
  );
}

export function EngineReadyNote() {
  return (
    <span className="muted small">
      <CircleCheck className="icon ic-good" aria-hidden="true" /> Python is ready
    </span>
  );
}
