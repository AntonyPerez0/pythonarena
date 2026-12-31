import { lazy, Suspense, useCallback, useMemo, useRef, useState } from "react";
import { Play } from "lucide-react";
import type { Exercise } from "../content/types";
import { grade, runOnly, type FreeRun, type GradeResult } from "../grader/grade";
import { blankMatches, fillTemplate, parseTemplate } from "../grader/assemble.js";
import type { ChallengeProgress } from "../state/store";
import { NotAgreed, askToAgree } from "../lib/agree";
import type { ReportInfo } from "../lib/site";
import FilesEditor from "./FilesEditor";
import FillCode from "./FillCode";
import Results, { DiagnosticList, WrittenFiles } from "./Results";
import { CodeView } from "./highlight";
import SymbolBar from "./SymbolBar";
import HintsPanel from "./HintsPanel";
import { DownloadCard, ENGINE_INTENT, EngineErrorCard, UnsupportedCard, useEngineAutoload, useEngineStatus } from "./Engine";
import { engineSupported } from "../engine/client";
import { PYGAME_IMPORT } from "../engine/pygame-import";
import { splitFiles } from "../grader/files.js";

// A pygame challenge's window (loaded only for those challenges).
const WindowPanel = lazy(() => import("./WindowPanel"));

type Props = {
  ex: Exercise;
  progress?: ChallengeProgress;
  onChange: (patch: Partial<ChallengeProgress>) => void;
  /** Called when a check passes, with the source that was graded (not what the editor holds by then). */
  onPass: (info: { hintsUsed: number; sawSolution: boolean; code: string }) => void;
  /** What a "Report a problem" issue says (the code and last result are added). */
  report: Omit<ReportInfo, "code" | "result">;
};

/** A short summary of a result for screen readers; the results panel has the details. */
function announce(r: GradeResult): string {
  if (r.status === "pass") return "All tests passed.";
  if (r.status === "syntax-error") return "Python couldn't read your code. The error is explained below the editor.";
  if (r.status === "call-error") return "The test couldn't call your code. What to change is explained below the editor.";
  if (r.status === "internal-error") return "Python couldn't check this. Try again.";
  const failed = r.tests.filter((t) => !t.pass).length;
  const rules = r.ruleProblems.length ? ` ${r.ruleProblems.length} rule${r.ruleProblems.length > 1 ? "s" : ""} not met.` : "";
  return `${failed ? `${failed} of ${r.tests.length} tests failed.` : "All tests passed."}${rules} Details are below the editor.`;
}

function announceRun(r: FreeRun): string {
  if (r.status === "syntax-error") return "Python couldn't read your code. The error is explained below the input box.";
  if (r.status === "internal-error") return "Python couldn't run this. Try again.";
  const files = r.written?.length ? ` and the ${r.written.length === 1 ? "file" : "files"} it wrote` : "";
  if (!r.note) return `The program finished. Its output${files} ${files ? "are" : "is"} below the input box.`;
  // It ended normally but printed an error message (to sys.stderr).
  if (r.run && r.run.exitCode === 0 && !r.run.timedOut && !r.run.truncated) return `The program finished but printed an error. The output${files} and an explanation are below the input box.`;
  return `The program ran and stopped with a problem. The output${files} and an explanation are below the input box.`;
}

/** The editor (or the fill-in code), Check, Run with my input, results, hints and the solution. */
export default function Workbench({ ex, progress, onChange, onPass, report }: Props) {
  const isFill = ex.kind === "fill";
  const blanksOf = parseTemplate(ex.seed).blanks as { answer: string; accept: string[] }[];
  const [code, setCode] = useState(progress?.code ?? ex.seed);
  const [blanks, setBlanks] = useState<string[]>(progress?.blanks ?? blanksOf.map(() => ""));
  const [busy, setBusy] = useState<"check" | "run" | null>(null);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [stdin, setStdin] = useState(ex.tests[0]?.stdin ?? "");
  const [freeRun, setFreeRun] = useState<FreeRun | null>(null);
  const [showConsole, setShowConsole] = useState(false);
  // Counts finished checks (the browser tests wait on it).
  const [checks, setChecks] = useState(0);
  const status = useEngineStatus();
  const askFirst = useEngineAutoload();
  const busyRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const hintsUsed = progress?.hintsUsed ?? 0;
  const attempts = progress?.attempts ?? 0;
  const sawSolution = !!progress?.sawSolution;

  const source = isFill ? fillTemplate(ex.seed, blanks) : code;
  // A challenge whose program reads files: "Run with my input" gets the same files as the first test.
  const inputFiles = ex.tests.find((t) => t.files)?.files;
  // Its checks give the program command-line arguments, but "Run with my input" doesn't (so it shows
  // what the program does without them): the run box says so.
  const checksGiveArgs = ex.tests.some((t) => t.args?.length);
  // A challenge whose tests call functions: "Run with my input" runs the program as it is, which runs
  // the code under if __name__ == "__main__": too.
  const callsOnly = ex.tests.length > 0 && ex.tests.every((t) => t.call != null);
  // A pygame challenge: "Run with my input" opens its window, with what the first test does in it. The
  // window keeps the code it started with (see WindowPanel); "Run it again" starts it on the code as it is now.
  const windowTest = ex.tests.find((t) => !t.hidden && t.window) ?? ex.tests.find((t) => t.window);
  const pygame = !!windowTest || PYGAME_IMPORT.test(source);
  const windowFiles = useMemo(() => (pygame && showConsole ? (splitFiles(source) as { path: string; text: string }[]) : []), [pygame, showConsole, source]);
  const [windowRun, setWindowRun] = useState(0);

  const check = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      // The first run asks about the terms, before anything on the page changes.
      if (!(await askToAgree())) return;
      setBusy("check");
      setFreeRun(null);
      const r = await grade(ex, source);
      setResult(r);
      setChecks((n) => n + 1);
      if (r.status !== "internal-error") onChange({ attempts: attempts + 1 });
      // On a desktop the editor fills the window, so bring the results into view.
      requestAnimationFrame(() =>
        boxRef.current?.querySelector(".results")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }),
      );
      if (r.status === "pass") onPass({ hintsUsed, sawSolution, code: source });
    } catch (e) {
      if (!(e instanceof NotAgreed)) throw e;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [ex, source, onPass, onChange, hintsUsed, sawSolution, attempts]);

  const runFree = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      if (!(await askToAgree())) return;
      setBusy("run");
      const r = await runOnly(source, stdin, inputFiles);
      setFreeRun(r);
      setChecks((n) => n + 1);
    } catch (e) {
      if (!(e instanceof NotAgreed)) throw e;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  /** Shows or hides the input box, or a pygame program's window, which runs the program as it opens. */
  const toggleConsole = async () => {
    if (pygame && !showConsole && !(await askToAgree())) return;
    setShowConsole(!showConsole);
  };

  /** "Run it again" under a pygame program's window: a new window, which runs the code as it is now. */
  const runWindowAgain = async () => {
    if (await askToAgree()) setWindowRun((n) => n + 1);
  };

  const reset = () => {
    if (!confirm("Reset this challenge to its starting code? Your changes will be lost.")) return;
    setCode(ex.seed);
    setBlanks(blanksOf.map(() => ""));
    setResult(null);
    // The last run (its output and error marks) was of the old code; an open window starts over on the starting code.
    setFreeRun(null);
    if (showConsole && pygame) setWindowRun((n) => n + 1);
    onChange({ code: ex.seed, blanks: blanksOf.map(() => "") });
  };

  const wrongBlanks = isFill && result && result.status !== "pass" ? blanksOf.map((b, i) => !blankMatches(b, blanks[i])) : [];
  const waiting = status.state !== "ready";
  const unsupported = !engineSupported();
  const busyLabel = waiting ? (status.state === "loading" && status.stage !== "start" ? `Loading Python ${Math.round((status.loaded / Math.max(status.total, 1)) * 100)}%…` : "Starting Python…") : busy === "run" ? "Running…" : "Checking…";

  return (
    <div className="workbench" ref={boxRef} data-checks={checks} {...ENGINE_INTENT}>
      {unsupported ? <UnsupportedCard /> : askFirst && <DownloadCard what="Checking your code" />}
      {status.state === "error" && !unsupported && <EngineErrorCard message={status.message} />}
      {isFill ? (
        <FillCode
          template={ex.seed}
          values={blanks}
          wrong={wrongBlanks}
          autoFocus={false}
          onChange={(v) => {
            setBlanks(v);
            onChange({ blanks: v });
          }}
          onSubmit={check}
        />
      ) : (
        <FilesEditor
          value={code}
          onChange={(v) => {
            setCode(v);
            onChange({ code: v });
          }}
          onRun={check}
          diagnostics={result?.status === "syntax-error" ? result.diagnostics : freeRun?.status === "syntax-error" ? freeRun.diagnostics : undefined}
        />
      )}
      <SymbolBar container={boxRef} />

      <div className="actions">
        <button type="button" className="btn btn-primary" id="check" onClick={check} aria-busy={busy === "check" || undefined} aria-keyshortcuts="Control+Enter Meta+Enter" disabled={unsupported}>
          {busy === "check" ? (
            busyLabel
          ) : (
            <>
              Check <kbd aria-hidden="true">Ctrl ↵</kbd>
            </>
          )}
        </button>
        {!isFill && (
          <button type="button" className="btn" aria-expanded={showConsole} onClick={toggleConsole} disabled={unsupported}>
            {showConsole ? (pygame ? "Hide the window" : "Hide my input") : pygame ? "Run the window" : "Run with my input"}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={reset}>
          Reset
        </button>
      </div>

      {showConsole && pygame && (
        <div className="freerun" data-window-runs={windowRun}>
          <Suspense fallback={<p className="muted">Loading the window…</p>}>
            <WindowPanel
              key={windowRun}
              files={windowFiles}
              assets={ex.assets}
              given={windowTest?.files}
              stdin={stdin}
              start={windowTest?.window}
              autoStart
              onRun={() => setChecks((n) => n + 1)}
              label="Your program's window"
            />
          </Suspense>
          <p className="muted small">
            {windowTest?.window?.events.length ? "It starts with what the task's test does in the window. " : ""}Changed your code? <button type="button" className="btn-link" onClick={runWindowAgain}>Run it again</button>.
          </p>
        </div>
      )}

      {showConsole && !pygame && (
        <div className="freerun">
          <label className="lbl" htmlFor="stdin">
            Input (the lines input() reads, one per line)
          </label>
          <textarea id="stdin" className="stdin" rows={3} value={stdin} onChange={(e) => setStdin(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" wrap="off" />
          {inputFiles && <p className="muted small">The program can also read {Object.keys(inputFiles).join(" and ")}, as in the task.</p>}
          {checksGiveArgs && <p className="muted small">Run starts your program without command-line arguments: only the checks give it the arguments of the task.</p>}
          {callsOnly && <p className="muted small">Run runs your file as a program, including the code under <code>if __name__ == "__main__":</code>. The checks call your functions instead.</p>}
          <button type="button" className="btn" onClick={runFree} aria-busy={busy === "run" || undefined}>
            <Play className="icon" aria-hidden="true" /> {busy === "run" ? busyLabel : "Run"}
          </button>
          {freeRun && (
            <div className="results">
              {freeRun.status === "internal-error" ? (
                <div className="banner banner-fail">{`Python couldn't run this (${freeRun.internalError}). Try again.`}</div>
              ) : freeRun.status === "syntax-error" ? (
                <DiagnosticList diagnostics={freeRun.diagnostics} raw={freeRun.errorOutput} multiFile={freeRun.multiFile} />
              ) : null}
              {freeRun.status === "ran" && (
                <>
                  <span className="lbl">Output</span>
                  {/* What the program printed and its error messages, in the order it wrote them. */}
                  <pre tabIndex={0} className="console">
                    {freeRun.run?.output || "(no output)"}
                  </pre>
                  {freeRun.note && <div className="t-note">{freeRun.note}</div>}
                  <WrittenFiles files={freeRun.written} />
                </>
              )}
            </div>
          )}
        </div>
      )}

      <p className="visually-hidden" role="status" aria-live="polite">
        {busy === "check" ? "Checking your code." : busy === "run" ? "Running your program." : freeRun ? announceRun(freeRun) : result ? announce(result) : ""}
      </p>
      {result && <Results result={result} />}

      <HintsPanel
        hints={ex.hints}
        hintsUsed={hintsUsed}
        attempts={attempts}
        failing={!!result && result.status !== "pass"}
        onHint={(n) => onChange({ hintsUsed: n })}
        onShowSolution={() => onChange({ sawSolution: true })}
        solution={
          <>
            <div className="lbl">A solution (typing it in yourself helps it stick)</div>
            <CodeView code={ex.solution} label="Solution" />
            {isFill && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const answers = blanksOf.map((b) => b.answer);
                  setBlanks(answers);
                  onChange({ blanks: answers });
                }}
              >
                Fill the blanks for me
              </button>
            )}
          </>
        }
        report={() => ({ ...report, code: source, result: result ? announce(result) : undefined })}
      />
    </div>
  );
}
