// Tests of how the page reads what the run worker sends (src/engine/messages.ts): the worker runs
// programs from anyone, so every message is checked. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { MAX_TEXT, pngBytes, readMessage } from "../src/engine/messages.ts";

/** The start of a PNG file of this size (its header is all that is checked). */
function png(width, height, length = 64) {
  const b = new Uint8Array(length);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

test("the worker's own messages come through as they are", () => {
  assert.deepEqual(readMessage({ type: "ready" }), { type: "ready" });
  assert.deepEqual(readMessage({ type: "done" }), { type: "done" });
  assert.deepEqual(readMessage({ type: "need", name: "pygame-ce" }), { type: "need", name: "pygame-ce" });
  assert.deepEqual(readMessage({ type: "start", index: 2 }), { type: "start", index: 2 });
  const chunks = [{ stream: "stdout", text: "a" }, { stream: "stderr", text: "b" }];
  assert.deepEqual(readMessage({ type: "output", index: 0, chunks }), { type: "output", index: 0, chunks });
  const picture = png(240, 160);
  assert.deepEqual(readMessage({ type: "frame", index: 0, frame: { index: 3, log: "fill", png: picture, title: "T", ms: 16.7, same: true } }), { type: "frame", index: 0, frame: { index: 3, log: "fill", png: picture, title: "T", ms: 16.7, same: true } });
  const result = { stdout: "4\n", stderr: "", output: "4\n", exitCode: 0, timedOut: false, truncated: false, ms: 1.5, files: { "a.txt": "x", "b.bin": new Uint8Array([1]) }, callStart: 0, callError: false, loadInput: false, callValue: "value", window: { frames: 2, budget: 60, size: [240, 160], title: "T", ended: "closed", log: "fill", png: picture } };
  assert.deepEqual(readMessage({ type: "result", index: 1, result }), { type: "result", index: 1, result });
});

test("anything else is dropped", () => {
  for (const m of [null, undefined, 1, "done", [], {}, { type: "toString" }, { type: "eval", code: "1" }, { type: "start" }, { type: "start", index: -1 }, { type: "start", index: 0.5 }, { type: "start", index: "0" }, { type: "output", index: 0 }, { type: "need", name: {} }, { type: "result", index: 0, result: "x" }, { type: "frame", index: 0, frame: { index: 0 } }, { type: "frame", index: 0, frame: null }]) assert.equal(readMessage(m), null, JSON.stringify(m));
});

test("wrong kinds of value become empty ones, never objects the page would show", () => {
  const { result } = readMessage({ type: "result", index: 0, result: { stdout: { toString: "x" }, stderr: ["a"], output: 5, exitCode: "0", timedOut: true, truncated: "yes", ms: NaN, files: ["a"], callStart: -1, callError: 1, callValue: "other", window: { frames: "9", size: [1, "2"], title: {}, ended: "x", log: null, png: "data:image/png,x" }, internalError: "<b>" } });
  assert.deepEqual(result, { stdout: "", stderr: "", output: "", exitCode: null, timedOut: false, truncated: false, ms: 0, files: {}, callStart: null, callError: false, loadInput: false, callValue: null, window: { frames: 0, budget: 0, size: null, title: "", ended: "stopped", log: "", png: null } });
  assert.deepEqual(readMessage({ type: "output", index: 0, chunks: [{ stream: "__proto__", text: "x" }, { stream: "stdout", text: 1 }, null, { stream: "stdout", text: "ok" }] }).chunks, [{ stream: "stdout", text: "ok" }]);
});

test("sizes are limited: text, names, the number of files and their bytes", () => {
  assert.equal(readMessage({ type: "output", index: 0, chunks: [{ stream: "stdout", text: "x".repeat(MAX_TEXT + 5) }] }).chunks[0].text.length, MAX_TEXT);
  assert.equal(readMessage({ type: "fatal", message: "x".repeat(9999) }).message.length, 2000);
  assert.equal(readMessage({ type: "fatal" }).message, "the Python engine stopped unexpectedly");
  const files = (v) => Object.keys(readMessage({ type: "result", index: 0, result: { files: v } }).result.files);
  assert.equal(files(Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`f${i}`, ""]))).length, 1000);
  assert.deepEqual(files({ a: new Uint8Array(20 << 20), b: new Uint8Array(20 << 20), c: "x" }), ["a"]);
  assert.deepEqual(files({ a: { html: 1 }, b: "x", c: new ArrayBuffer(4) }), ["b"]);
});

test("a picture is a PNG of a sensible size or nothing", () => {
  assert.ok(pngBytes(png(1600, 1600)));
  assert.equal(pngBytes(png(0, 10)), null);
  assert.equal(pngBytes(png(60000, 60000)), null);
  assert.equal(pngBytes(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>")), null);
  assert.equal(pngBytes("data:image/png;base64,AAAA"), null);
  assert.equal(pngBytes(new Uint8Array(4)), null);
});
