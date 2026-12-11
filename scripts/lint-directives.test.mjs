// A rule, not a test of a feature: this repository does not run ESLint or a Python linter
// (the checks are tsc --noEmit, the unit tests and the build's own checks). An eslint-disable
// comment or a # noqa comment suppresses nothing. It only claims a linter vouched for the line,
// and the next file copies it. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SELF = path.relative(root, fileURLToPath(import.meta.url));

function* sources(dir, ext) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) yield* sources(file, ext);
    else if (ext.test(name)) yield file;
  }
}

/** Lines under src/ and scripts/ that match `pattern`, except this file. */
function hits(ext, pattern) {
  const found = [];
  for (const top of ["src", "scripts"]) {
    for (const file of sources(path.join(root, top), ext)) {
      const rel = path.relative(root, file);
      if (rel === SELF) continue;
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (pattern.test(line)) found.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
  }
  return found;
}

test("no eslint-disable comments: ESLint is not part of this repository", () => {
  const found = hits(/\.(?:[cm]?[jt]sx?)$/, /eslint-(?:disable|enable)/);
  assert.deepEqual(
    found,
    [],
    "These comments switch off ESLint, which this repository does not run (no dependency, no config, no CI step). " +
      "Delete the directive. If the line needs an explanation, write it in plain words. " +
      "If ESLint is added to the project, delete this test with it.\n" +
      found.join("\n"),
  );
});

test("no # noqa comments: Ruff and flake8 are not part of this repository", () => {
  const found = hits(/\.py$/, /#\s*noqa\b/);
  assert.deepEqual(
    found,
    [],
    "These comments switch off Ruff or flake8, which this repository does not run (no dependency, no config, no CI step). " +
      "Delete the # noqa and keep any reason as a plain comment. " +
      "If Ruff or flake8 is added to the project, delete this test with it.\n" +
      found.join("\n"),
  );
});
