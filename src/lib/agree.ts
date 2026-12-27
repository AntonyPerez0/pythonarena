// The question before a visitor's first run of code: do they accept the terms (/terms/)? Every program
// starts in runPython (src/engine/client.ts), which asks here first, so nothing runs before "I agree". The
// pages ask here too, before they show "Running" or change anything, so "Not now" leaves no trace. The
// question itself is src/components/AgreeDialog.tsx.
//
// The answer is saved in this browser under its own key. It isn't progress: transfer links, progress files
// and problem reports never carry it, and "Delete all progress" leaves it.

/**
 * The version of the terms that people accept. Raising it asks everyone again before their next run, so
 * raise it only for changes that matter to people, not for a reworded sentence or a new date.
 */
export const TERMS_VERSION = 1;

export const AGREED_KEY = "python-arena-agreed";

/** What is saved: the version accepted, and when (an ISO date and time). */
export type Agreed = { version: number; date: string };

/** What a run ends with when the visitor didn't agree: nothing ran and nothing went wrong, so callers just stop. */
export class NotAgreed extends Error {
  constructor() {
    super("The program wasn't run: the terms weren't accepted.");
    this.name = "NotAgreed";
  }
}

/** The saved answer, or null when there is none, it's damaged, or the browser blocks storage. */
export function readAgreed(): Agreed | null {
  try {
    const a = JSON.parse(localStorage.getItem(AGREED_KEY) ?? "null");
    return a && Number.isInteger(a.version) && a.version > 0 && typeof a.date === "string" && !Number.isNaN(Date.parse(a.date)) ? { version: a.version, date: a.date } : null;
  } catch {
    return null;
  }
}

/** The version accepted on this page, for a browser that blocks storage: it lasts until the page closes. */
let here = 0;

/** Whether this version of the terms was accepted (`version` is only for the tests). Read each time, so another tab's answer counts. */
export function hasAgreed(version = TERMS_VERSION): boolean {
  return here >= version || (readAgreed()?.version ?? 0) >= version;
}

function saveAgreed() {
  const already = hasAgreed();
  here = TERMS_VERSION;
  // Accepted in another tab while this one asked: the first date stays.
  if (already) return;
  try {
    localStorage.setItem(AGREED_KEY, JSON.stringify({ version: TERMS_VERSION, date: new Date().toISOString() } satisfies Agreed));
  } catch {
    /* storage full or blocked: `here` remembers it */
  }
}

/** The question on the screen: answered once, by answerQuestion. */
export type Question = { resolve: (agreed: boolean) => void };

let open: Question | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const openQuestion = () => open;

export function subscribeQuestion(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/**
 * Whether a program may run: true at once when the terms were accepted, otherwise the visitor's answer.
 * While the question is open, anything else that asks gets false: one question starts at most one run.
 */
export function askToAgree(): Promise<boolean> {
  if (hasAgreed()) return Promise.resolve(true);
  if (open) return Promise.resolve(false);
  return new Promise((resolve) => {
    open = { resolve };
    notify();
  });
}

/** The visitor's answer to a question: "I agree" is saved, anything else is asked again at the next run. */
export function answerQuestion(question: Question, agreed: boolean) {
  if (open !== question) return;
  open = null;
  if (agreed) saveAgreed();
  notify();
  question.resolve(agreed);
}
