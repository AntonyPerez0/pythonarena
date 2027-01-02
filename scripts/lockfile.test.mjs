// Tests of the versions that package-lock.json resolves. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("no copy of ws is below 8.23.4", () => {
  const { packages } = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
  const copies = Object.entries(packages).filter(([path]) => path.endsWith("node_modules/ws"));
  assert.ok(copies.length > 0, "found no ws");
  for (const [path, { version }] of copies) {
    const [major, minor, patch] = version.split(/[.+-]/).map(Number);
    assert.ok(major > 8 || (major === 8 && (minor > 23 || (minor === 23 && patch >= 4))), `${path} is ${version}`);
  }
});
