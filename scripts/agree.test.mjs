// Tests of the question before the first run (src/lib/agree.ts): what counts as an accepted answer, what is
// saved, a browser that blocks storage, a raised version, one question at a time; that no program reaches
// Python's worker before "I agree" (runPython in src/engine/client.ts); and that the answer stays out of the
// progress, transfer links, progress files and problem reports. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { decodeTransfer, encodeTransfer, fileText, makeTransfer } from "../src/lib/transfer.ts";
import { AGREED_KEY, TERMS_VERSION } from "../src/lib/agree.ts";

/** A stand-in for the browser's localStorage. */
function storage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k) };
}
const use = (value) => Object.defineProperty(globalThis, "localStorage", { configurable: true, ...(typeof value === "function" ? { get: value } : { value }) });
const blocked = () => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};
let pages = 0;
/** src/lib/agree.ts as a page that has just opened has it. */
const newPage = () => import(`../src/lib/agree.ts?page=${pages++}`);
const DATE = "2026-12-27T10:00:00.000Z";
const answered = (version = TERMS_VERSION, date = DATE) => ({ [AGREED_KEY]: JSON.stringify({ version, date }) });

test("nothing saved: a run asks; no answer is saved unless it is \"I agree\", and the next run asks again", async () => {
  const store = storage();
  use(store);
  const a = await newPage();
  assert.equal(a.hasAgreed(), false);
  let shown = 0;
  a.subscribeQuestion(() => shown++);
  const run = a.askToAgree();
  assert.ok(a.openQuestion());
  assert.equal(shown, 1);
  a.answerQuestion(a.openQuestion(), false);
  assert.equal(await run, false);
  assert.equal(a.openQuestion(), null);
  assert.equal(store.map.size, 0);
  const next = a.askToAgree();
  assert.ok(a.openQuestion());
  a.answerQuestion(a.openQuestion(), true);
  assert.equal(await next, true);
  const saved = JSON.parse(store.map.get(AGREED_KEY));
  assert.deepEqual(Object.keys(saved).sort(), ["date", "version"]);
  assert.equal(saved.version, TERMS_VERSION);
  assert.ok(Math.abs(Date.parse(saved.date) - Date.now()) < 10_000);
  assert.deepEqual([...store.map.keys()], [AGREED_KEY]);
  // From now on, here and on a page opened later, nothing asks.
  assert.equal(await a.askToAgree(), true);
  assert.equal(a.openQuestion(), null);
  assert.equal(await (await newPage()).askToAgree(), true);
});

test("while the question is open, whatever else asks doesn't run, and an old question's answer changes nothing", async () => {
  use(storage());
  const a = await newPage();
  const first = a.askToAgree();
  const question = a.openQuestion();
  assert.equal(await a.askToAgree(), false);
  assert.equal(a.openQuestion(), question);
  a.answerQuestion(question, false);
  assert.equal(await first, false);
  const second = a.askToAgree();
  a.answerQuestion(question, true);
  assert.ok(a.openQuestion() && !a.hasAgreed());
  a.answerQuestion(a.openQuestion(), true);
  assert.equal(await second, true);
});

test("damaged answers don't count", async () => {
  const a = await newPage();
  const bad = ["", "{", "null", "1", '"yes"', "[]", "{}", '{"version":1}', `{"date":"${DATE}"}`, `{"version":"1","date":"${DATE}"}`, `{"version":true,"date":"${DATE}"}`, `{"version":1.5,"date":"${DATE}"}`, `{"version":0,"date":"${DATE}"}`, `{"version":-1,"date":"${DATE}"}`, '{"version":1,"date":"soon"}', '{"version":1,"date":1}'];
  for (const text of bad) {
    use(storage({ [AGREED_KEY]: text }));
    assert.equal(a.readAgreed(), null, text);
    assert.equal(a.hasAgreed(), false, text);
  }
  use(storage(answered()));
  assert.deepEqual(a.readAgreed(), { version: TERMS_VERSION, date: DATE });
  assert.equal(a.hasAgreed(), true);
});

test("a raised version asks again; an answer to a newer version counts for an older page", async () => {
  use(storage(answered()));
  const a = await newPage();
  assert.equal(a.hasAgreed(TERMS_VERSION + 1), false);
  use(storage(answered(TERMS_VERSION + 1)));
  assert.equal(a.hasAgreed(), true);
  // An answer given on this very page is one to its own version too.
  use(storage());
  const b = await newPage();
  const run = b.askToAgree();
  b.answerQuestion(b.openQuestion(), true);
  assert.equal(await run, true);
  assert.equal(b.hasAgreed(), true);
  assert.equal(b.hasAgreed(TERMS_VERSION + 1), false);
});

test("with storage blocked or full, the answer lasts until the page closes", async () => {
  const full = { getItem: () => null, setItem: () => { throw new DOMException("full", "QuotaExceededError"); } };
  for (const value of [blocked, full]) {
    use(value);
    const a = await newPage();
    const run = a.askToAgree();
    a.answerQuestion(a.openQuestion(), true);
    assert.equal(await run, true);
    assert.equal(await a.askToAgree(), true);
    assert.equal((await newPage()).hasAgreed(), false);
  }
});

test("an answer given in another tab counts at once, and its date stays", async () => {
  const store = storage();
  use(store);
  const a = await newPage();
  const run = a.askToAgree();
  store.setItem(AGREED_KEY, answered()[AGREED_KEY]);
  assert.equal(a.hasAgreed(), true);
  a.answerQuestion(a.openQuestion(), true);
  assert.equal(await run, true);
  assert.equal(JSON.parse(store.map.get(AGREED_KEY)).date, DATE);
});

/** Bundles TypeScript modules of the site into one, with stand-ins for some of the files they import. */
async function bundle(contents, standIns = {}) {
  const out = await build({
    stdin: { contents, resolveDir: new URL("../src", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    define: { "import.meta.env.BASE_URL": '"/"' },
    plugins: [
      {
        name: "stand-ins",
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ path }) => (path in standIns ? { path, namespace: "stand-in" } : undefined));
          b.onLoad({ filter: /.*/, namespace: "stand-in" }, ({ path }) => ({ contents: standIns[path], loader: "js" }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}#${pages++}`);
}

test("runPython hands no program to the worker before \"I agree\": without it, it rejects with NotAgreed; Python itself may start before", async () => {
  use(storage());
  globalThis.location ??= { origin: "http://127.0.0.1" };
  const posted = (globalThis.__posted = []);
  // A worker that answers as Python's does, and prints nothing.
  const site = await bundle('export * from "./engine/client"; export * from "./lib/agree";', {
    "./files": "export const engineFiles = async () => ({}); export const packageFile = async () => new ArrayBuffer(0);",
    "./manifest": 'export const CACHE_PREFIX = "a"; export const OLD_CACHE_PREFIX = "b"; export const downloadSize = () => 0; export const engineManifest = () => ({ version: "1", files: {}, gzip: {}, order: [] });',
    "./support": "export const engineSupported = () => true;",
    "./runner": `export const startRunner = async () => {
      const runner = { onMessage() {}, onError() {}, post(m) {
        globalThis.__posted.push(m);
        const say = (...all) => setTimeout(() => all.forEach((x) => runner.onMessage(x)));
        if (m.type === "init") say({ type: "ready" });
        if (m.type === "run") say(...m.cases.flatMap((_, index) => [{ type: "start", index }, { type: "result", index, result: { exitCode: 0 } }]), { type: "done" });
      } };
      return runner;
    };`,
  });
  const files = [{ path: "main.py", text: "print(1)\n" }];
  await site.engineReady();
  assert.deepEqual(posted.map((m) => m.type), ["init"]);
  const refused = site.runPython(files, [{ stdin: "" }]);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(site.openQuestion());
  assert.deepEqual(posted.map((m) => m.type), ["init"]);
  // Another run asked for meanwhile doesn't wait behind the question: it ends too.
  await assert.rejects(site.runPython(files, []), site.NotAgreed);
  site.answerQuestion(site.openQuestion(), false);
  await assert.rejects(refused, site.NotAgreed);
  assert.deepEqual(posted.map((m) => m.type), ["init"]);
  const run = site.runPython(files, [{ stdin: "" }, { stdin: "" }]);
  site.answerQuestion(site.openQuestion(), true);
  assert.deepEqual((await run).map((r) => r.exitCode), [0, 0]);
  assert.equal((await site.runPython(files, []))[0].exitCode, 0);
  assert.deepEqual(posted.map((m) => m.type), ["init", "run", "run"]);
});

test("the answer is no part of the progress: not in transfer links, progress files or problem reports; importing and deleting progress leave it", async () => {
  const store = storage({ ...answered(), "python-arena-playground": JSON.stringify({ code: "print(1)\n", stdin: "", savedAt: 1 }) });
  use(store);
  const site = await bundle('export * from "./state/store"; export { reportProgramUrl, reportUrl } from "./lib/site";', { react: "export const useSyncExternalStore = () => {};" });
  site.patchChallenge("printing-first-program", 0, { done: true, code: "print(2)\n", attempts: 1 });
  const transfer = makeTransfer(site.getState(), site.readPlayground(), true, 1_760_000_000_000);
  const link = await encodeTransfer(transfer);
  const texts = [JSON.stringify(site.getState()), JSON.stringify(await decodeTransfer(`#${link}`)), fileText(transfer), site.reportUrl({ kind: "Drill", title: "t", id: "i", code: "print(1)\n" }), site.reportProgramUrl("https://example.org/")];
  for (const text of texts) assert.ok(!text.includes(DATE) && !decodeURIComponent(text).includes(DATE) && !/agreed/i.test(text), text);
  site.importProgress(site.getState(), null);
  site.resetProgress();
  assert.equal(store.map.get(AGREED_KEY), answered()[AGREED_KEY]);
});
