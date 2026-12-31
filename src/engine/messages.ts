// Everything the run worker sends, checked before the page uses it. The worker runs programs that may come
// from anyone, and a program can send messages of its own (Python reaches the worker's JavaScript), so a
// message is only ever text, numbers, files and PNG pictures of a sensible size. What isn't is dropped.
import type { RunResult, WindowFrame, WindowResult } from "./types";

export type OutputChunk = { stream: "stdout" | "stderr"; text: string };
export type WorkerMessage =
  | { type: "ready" }
  | { type: "fatal"; message: string }
  | { type: "need"; name: string }
  | { type: "start"; index: number }
  | { type: "output"; index: number; chunks: OutputChunk[] }
  | { type: "frame"; index: number; frame: WindowFrame }
  | { type: "result"; index: number; result: RunResult }
  | { type: "done" };

/** The harness stops a program at 64 K characters (OUTPUT_LIMIT in arena.py); these are well past what it lets through. */
export const MAX_TEXT = 256 * 1024;
const MAX_FILES = 1000;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_PNG_BYTES = 32 * 1024 * 1024;
/** The window's largest side is 1600 pixels (MAX_SIDE in arena_pygame.py). */
const MAX_SIDE = 4096;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : "");
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const bytes = (v: unknown): v is Uint8Array => v instanceof Uint8Array;

/** A PNG file's bytes, or null for anything else (or a picture too large to draw). */
export function pngBytes(v: unknown): Uint8Array | null {
  if (!bytes(v) || v.length < 33 || v.length > MAX_PNG_BYTES) return null;
  if (![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52].every((b, i) => v[i] === b)) return null;
  const head = new DataView(v.buffer, v.byteOffset, v.byteLength);
  const [w, h] = [head.getUint32(16), head.getUint32(20)];
  return w > 0 && h > 0 && w <= MAX_SIDE && h <= MAX_SIDE ? v : null;
}

function readFiles(v: unknown): Record<string, string | Uint8Array> {
  if (!isObject(v)) return {};
  let room = MAX_FILE_BYTES;
  const files: [string, string | Uint8Array][] = [];
  for (const [name, data] of Object.entries(v).slice(0, MAX_FILES)) {
    if (typeof data !== "string" && !bytes(data)) continue;
    room -= data.length;
    if (room < 0) break;
    files.push([name.slice(0, 1000), data]);
  }
  return Object.fromEntries(files);
}

function readWindow(v: unknown): WindowResult | null {
  if (!isObject(v)) return null;
  const size = Array.isArray(v.size) ? v.size.map(count) : [];
  return {
    frames: count(v.frames) ?? 0,
    budget: count(v.budget) ?? 0,
    size: size.length === 2 && size[0] !== null && size[1] !== null ? [size[0], size[1]] : null,
    title: text(v.title, 1000),
    ended: v.ended === "program" || v.ended === "closed" ? v.ended : "stopped",
    log: text(v.log),
    png: pngBytes(v.png),
  };
}

function readResult(v: unknown): RunResult | null {
  if (!isObject(v)) return null;
  return {
    stdout: text(v.stdout),
    stderr: text(v.stderr),
    output: text(v.output),
    exitCode: typeof v.exitCode === "number" && Number.isSafeInteger(v.exitCode) ? v.exitCode : null,
    timedOut: false,
    truncated: v.truncated === true,
    ms: number(v.ms),
    files: readFiles(v.files),
    callStart: count(v.callStart),
    callError: v.callError === true,
    loadInput: v.loadInput === true,
    callValue: v.callValue === "none" || v.callValue === "value" ? v.callValue : null,
    window: readWindow(v.window),
  };
}

/** A message from the worker as the page may use it, or null for one it can't be. */
export function readMessage(raw: unknown): WorkerMessage | null {
  if (!isObject(raw)) return null;
  const index = count(raw.index);
  switch (raw.type) {
    case "ready":
    case "done":
      return { type: raw.type };
    case "fatal":
      return { type: "fatal", message: text(raw.message, 2000) || "the Python engine stopped unexpectedly" };
    case "need":
      return typeof raw.name === "string" ? { type: "need", name: raw.name.slice(0, 100) } : null;
    case "start":
      return index === null ? null : { type: "start", index };
    case "output": {
      if (index === null || !Array.isArray(raw.chunks)) return null;
      const chunks = raw.chunks.slice(0, 1000).flatMap((c: unknown): OutputChunk[] => (isObject(c) && (c.stream === "stdout" || c.stream === "stderr") && typeof c.text === "string" ? [{ stream: c.stream, text: text(c.text) }] : []));
      return { type: "output", index, chunks };
    }
    case "frame": {
      const f = raw.frame;
      const n = isObject(f) ? count(f.index) : null;
      if (index === null || !isObject(f) || !n) return null;
      return { type: "frame", index, frame: { index: n, log: text(f.log), png: pngBytes(f.png), title: text(f.title, 1000), ms: number(f.ms), ...(f.same === true ? { same: true } : {}) } };
    }
    case "result": {
      const result = readResult(raw.result);
      return index === null || !result ? null : { type: "result", index, result };
    }
    default:
      return null;
  }
}
