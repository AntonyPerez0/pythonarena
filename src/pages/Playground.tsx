import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Link2, Play, RotateCcw } from "lucide-react";
import FilesEditor from "../components/FilesEditor";
import SymbolBar from "../components/SymbolBar";
import { DiagnosticList, WrittenFiles } from "../components/Results";
import { DownloadCard, ENGINE_INTENT, EngineErrorCard, UnsupportedCard, useEngineAutoload, useEngineStatus } from "../components/Engine";
import { engineSupported } from "../engine/client";
import { PYGAME_IMPORT } from "../engine/pygame-import";
import { runOnly, type FreeRun } from "../grader/grade";
import { NotAgreed, askToAgree } from "../lib/agree";
import { decodeShare, encodeShare } from "../lib/share";
import { reportProgramUrl } from "../lib/site";
import { useTitle } from "../lib/title";
import { PLAYGROUND_KEY as KEY } from "../state/store";
import { course } from "../content";
import { splitFiles } from "../grader/files.js";

// A pygame program's window (loaded only for one).
const WindowPanel = lazy(() => import("../components/WindowPanel"));

const EXAMPLE = `name = input("What is your name? ")
print(f"Hello, {name}!")

for i in range(3):
    print(i + 1, "* 7 =", (i + 1) * 7)
`;

type Saved = { code: string; stdin: string };

function loadSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (s && typeof s.code === "string") return { code: s.code, stdin: typeof s.stdin === "string" ? s.stdin : "" };
  } catch {
    /* ignore */
  }
  return { code: EXAMPLE, stdin: "Ada\n" };
}

function save(s: Saved) {
  try {
    // savedAt: a transfer keeps the program saved later (src/lib/transfer.ts).
    localStorage.setItem(KEY, JSON.stringify({ ...s, savedAt: Date.now() }));
  } catch {
    /* storage full or blocked */
  }
}

function announce(r: FreeRun): string {
  if (r.status === "syntax-error") return "Python couldn't read your code. The error is explained below.";
  if (r.status === "internal-error") return "Python couldn't run this. Try again.";
  const files = r.written?.length ? ` and the ${r.written.length === 1 ? "file" : "files"} it wrote` : "";
  if (!r.note) return `The program finished. Its output${files} ${files ? "are" : "is"} below.`;
  // It ended normally but printed an error message (to sys.stderr).
  if (r.run && r.run.exitCode === 0 && !r.run.timedOut && !r.run.truncated) return `The program finished but printed an error. The output${files} and an explanation are below.`;
  return `The program stopped with a problem. The output${files} and an explanation are below.`;
}

const SHARED_NOTICE = "You opened a shared program. Python Arena didn't write or check it, so read it before you run it, and don't type passwords or personal details into it.";

/** The address that opens the program packed into this # part. */
const shareLink = (hash: string) => new URL(location.pathname, location.origin).href + hash;

/** Write and run any Python program, with your own input; share it as a link. */
export default function Playground() {
  useTitle("Playground");
  const [code, setCode] = useState(() => loadSaved().code);
  const [stdin, setStdin] = useState(() => loadSaved().stdin);
  // Opened from a share link: the learner's own saved program stays untouched until they edit the code.
  const [shared, setShared] = useState(false);
  // The link the program in the editor came from. It stays when the learner edits the program, which is
  // still mostly someone else's: its runs keep a worker of their own until another program takes its place.
  const [from, setFrom] = useState<string | null>(null);
  const [shareError, setShareError] = useState("");
  const [result, setResult] = useState<FreeRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState(0);
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  // What screen readers hear; the region is always on the page so every change is announced.
  const [live, setLive] = useState("");
  const engine = useEngineStatus();
  const askFirst = useEngineAutoload();
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const boxRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const sharedRef = useRef(false);
  sharedRef.current = shared;
  // Each run's number: a result that arrives after another program was put in the editor is dropped.
  const generation = useRef(0);
  // A pygame program runs in a window: each Run starts a new one.
  const pygame = PYGAME_IMPORT.test(code);
  const [windowRun, setWindowRun] = useState(0);
  const [windowCode, setWindowCode] = useState("");
  const [windowFrom, setWindowFrom] = useState<string | null>(null);
  const windowFiles = useMemo(() => splitFiles(windowCode) as { path: string; text: string }[], [windowCode]);

  // Another program is put in the editor (a share link, Back to my program, Example): the last one's
  // output and window go, and a run of it still going is dropped when it ends.
  const clearRuns = useCallback(() => {
    generation.current++;
    setResult(null);
    setWindowRun(0);
    setWindowCode("");
  }, []);

  const showOwn = useCallback(() => {
    const s = loadSaved();
    clearRuns();
    setCode(s.code);
    setStdin(s.stdin);
    setShared(false);
    setFrom(null);
  }, [clearRuns]);

  // A share link can arrive at any time: on load, pasted into this tab, or with Back and Forward.
  // Without one, the learner's own program is shown (for example after "Playground" in the menu).
  useEffect(() => {
    setShareError("");
    if (!hash || hash === "#") {
      if (sharedRef.current) showOwn();
      return;
    }
    let current = true;
    decodeShare(hash).then(
      (p) => {
        if (!current || !p) return;
        clearRuns();
        setCode(p.code);
        setStdin(p.stdin);
        setShared(true);
        setFrom(hash);
        setLive(`${SHARED_NOTICE} Your own playground program is still saved.`);
      },
      () => current && setShareError("This share link is damaged or too big, so it couldn't be opened. Your own program is shown instead."),
    );
    return () => {
      current = false;
    };
  }, [hash, showOwn, clearRuns]);

  const dropHash = () => navigate({ pathname, search }, { replace: true });

  const edit = (next: Partial<Saved>) => {
    const s = { code, stdin, ...next };
    if (next.code !== undefined) setCode(next.code);
    if (next.stdin !== undefined) setStdin(next.stdin);
    if (shared) {
      // Other input for a shared program: it is still that program, and the learner's own stays saved.
      if (next.code === undefined) return;
      // Editing its code makes it this learner's own.
      setShared(false);
      dropHash();
    }
    save(s);
  };

  const run = useCallback(async () => {
    const g = generation.current;
    // The first run asks about the terms, before anything on the page changes. A share link that opened
    // meanwhile put another program in the editor: this run was of the one before.
    if (!(await askToAgree()) || g !== generation.current) return;
    if (PYGAME_IMPORT.test(code)) {
      setResult(null);
      setWindowCode(code);
      setWindowFrom(from);
      setWindowRun((n) => n + 1);
      setLive("Running your program in its window.");
      return;
    }
    setWindowRun(0);
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus("");
    setLive("Running your program.");
    try {
      const r = await runOnly(code, stdin, undefined, { shared: from });
      // Example, a share link or "Back to my program" while it ran: this result is the old program's.
      if (g !== generation.current) return;
      setResult(r);
      setRuns((n) => n + 1);
      setLive(announce(r));
    } catch (e) {
      if (!(e instanceof NotAgreed)) throw e;
      setLive("");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [code, stdin, from]);

  const tell = (msg: string) => {
    setStatus(msg);
    setLive(msg);
  };

  const share = async () => {
    let part: string;
    try {
      part = await encodeShare({ code, stdin });
    } catch {
      setLink("");
      tell("This program and its input are too big for a link.");
      return;
    }
    const url = shareLink("#" + part);
    setLink(url);
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: "A Python program", url });
        tell("Shared.");
        return;
      } catch {
        /* cancelled: the link is still shown below */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      tell("Link copied. Anyone who opens it sees this program and its input.");
    } catch {
      tell("Copy the link below. Anyone who opens it sees this program and its input.");
    }
  };

  const waiting = engine.state !== "ready";
  const unsupported = !engineSupported();
  // What the program printed and its error messages, in the order it wrote them.
  const out = result?.status === "ran" ? (result.run?.output ?? "") : "";

  return (
    <div className="playground">
      <div className="page-head">
        <h1 ref={headingRef} tabIndex={-1}>
          Playground
        </h1>
        <p className="muted">Write any Python program and run it with your own input. It runs on your device with real Python (CPython 3.14), and it's saved in this browser.</p>
      </div>
      {shareError && (
        <p className="banner banner-fail" role="alert">
          {shareError}
        </p>
      )}
      {shared && (
        <div className="banner banner-info shared-notice">
          <div>
            <p>{SHARED_NOTICE}</p>
            <p className="small">
              Your own playground program is still saved; editing this one's code replaces it. <Link to="/terms/">Terms and privacy</Link>
              {from && (
                <>
                  {" "}
                  <span aria-hidden="true">·</span> <a href={reportProgramUrl(shareLink(from))}>Report this program</a>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              showOwn();
              dropHash();
              // The banner (and this button) goes away: keep the keyboard focus on the page.
              headingRef.current?.focus();
              setLive("Your own program is back in the editor.");
            }}
          >
            Back to my program
          </button>
        </div>
      )}
      <div className="workbench" ref={boxRef} data-checks={runs} {...ENGINE_INTENT}>
        {unsupported ? <UnsupportedCard /> : askFirst && <DownloadCard what="Running programs" now="write your program now" button="Run" />}
        {engine.state === "error" && !unsupported && <EngineErrorCard message={engine.message} />}
        <FilesEditor value={code} onChange={(v) => edit({ code: v })} onRun={run} diagnostics={result?.status === "syntax-error" ? result.diagnostics : undefined} minHeight="16rem" label="Python code editor" runAction="runs the program" canAddFiles />
        <SymbolBar container={boxRef} />
        <label className="lbl" htmlFor="pg-stdin">
          Input (the lines input() reads, one per line)
        </label>
        <textarea id="pg-stdin" className="stdin" rows={3} value={stdin} onChange={(e) => edit({ stdin: e.target.value })} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" />
        <p className="muted small">Input is typed in advance: each input() takes the next line, and the output shows it after the prompt, as a terminal would.</p>
        <div className="actions">
          <button type="button" className="btn btn-primary" id="check" onClick={run} aria-busy={busy || undefined} aria-keyshortcuts="Control+Enter Meta+Enter" disabled={unsupported}>
            {busy ? (
              waiting ? (
                "Starting Python…"
              ) : (
                "Running…"
              )
            ) : (
              <>
                <Play className="icon" aria-hidden="true" /> Run <kbd aria-hidden="true">Ctrl ↵</kbd>
              </>
            )}
          </button>
          <button type="button" className="btn" onClick={share}>
            <Link2 className="icon" aria-hidden="true" /> Share
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              if (!confirm("Replace your program with the example?")) return;
              clearRuns();
              edit({ code: EXAMPLE, stdin: "Ada\n" });
              setFrom(null);
            }}
          >
            <RotateCcw className="icon" aria-hidden="true" /> Example
          </button>
        </div>
        {link && (
          <div className="share-box">
            <label className="lbl" htmlFor="pg-link">
              Share link
            </label>
            <input id="pg-link" className="share-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          </div>
        )}
        <p className="visually-hidden" role="status" aria-live="polite">
          {live}
        </p>
        {status && <p className="small muted">{status}</p>}
        {pygame && !windowRun && (
          <p className="small muted">
            A pygame program runs in a window here, without sound. It can load the site's images: {course.images.map((n, i) => (
              <span key={n}>
                {i ? ", " : ""}
                <code>{n}</code>
              </span>
            ))}.
          </p>
        )}
        {windowRun > 0 && (
          <Suspense fallback={<p className="muted">Loading the window…</p>}>
            <WindowPanel key={windowRun} files={windowFiles} assets={course.images} stdin={stdin} autoStart onRun={() => setRuns((n) => n + 1)} label="Your program's window" shared={windowFrom} />
          </Suspense>
        )}
        {result && (
          <div className="results">
            {result.status === "internal-error" ? (
              <div className="banner banner-fail">{`Python couldn't run this (${result.internalError}). Try again.`}</div>
            ) : result.status === "syntax-error" ? (
              <>
                <div className="banner banner-fail">
                  <span>Python couldn't read your code</span>
                </div>
                <DiagnosticList diagnostics={result.diagnostics} raw={result.errorOutput} multiFile={result.multiFile} />
              </>
            ) : null}
            {result.status === "ran" && (
              <>
                <span className="lbl">Output</span>
                <pre tabIndex={0} className="console">
                  {out || "(no output)"}
                </pre>
                {result.note && <div className="t-note">{result.note}</div>}
                {result.run && <div className="muted small">Exit code {result.run.exitCode ?? "none"}</div>}
                <WrittenFiles files={result.written} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
