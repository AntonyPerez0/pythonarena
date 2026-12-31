// Tests of the Playground's share links (src/lib/share.ts): a program comes back as it was, and a
// link that unpacks to far more than a program is refused before it fills the page; and of the email
// that reports one (src/lib/site.ts).
// Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { MAX_SHARED_BYTES, decodeShare, encodeShare } from "../src/lib/share.ts";
import { CONTACT_EMAIL, reportProgramUrl } from "../src/lib/site.ts";
import { TransferError, decodeTransfer } from "../src/lib/transfer.ts";

const link = (key, bytes) => `#${key}=${Buffer.from(bytes).toString("base64url")}`;

test("share links: a program and its input come back as they were", async () => {
  const p = { code: 'def main():\r\n    print("\u00e4 \u{1f600}")\n', stdin: "Ada\n" };
  assert.deepEqual(await decodeShare("#" + (await encodeShare(p))), p);
  assert.deepEqual(await decodeShare(link("src", JSON.stringify({ c: "x", i: "" }))), { code: "x", stdin: "" });
  assert.equal(await decodeShare("#other"), null);
  await assert.rejects(decodeShare("#code=AAAA"));
});

test("share links: more than MAX_SHARED_BYTES is refused, packed or plain, and never made", async () => {
  const json = (n) => JSON.stringify({ c: "x".repeat(n), i: "" });
  const most = MAX_SHARED_BYTES - json(0).length;
  assert.equal((await decodeShare(link("code", deflateRawSync(json(most))))).code.length, most);
  await assert.rejects(decodeShare(link("code", deflateRawSync(json(most + 1)))), /too big/);
  await assert.rejects(decodeShare(link("code", deflateRawSync(json(60_000_000)))), /too big/);
  await assert.rejects(decodeShare(link("src", json(most + 1))), /too big/);
  await assert.rejects(encodeShare({ code: "x".repeat(MAX_SHARED_BYTES), stdin: "" }), /too big/);
});

test("Report this program: an email to the contact address with the share link in it, while the address stays under 1900 characters", () => {
  const body = (url) => new URL(url).searchParams.get("body");
  const start = "What does this program do that it shouldn't?\r\n\r\nWhere did you find the link?\r\n\r\nThe link:\r\n";
  const link = "https://pythonarena.org/playground/#code=a_b-c";
  const url = reportProgramUrl(link);
  assert.ok(url.startsWith(`mailto:${CONTACT_EMAIL}?subject=Report%20a%20shared%20program%20on%20Python%20Arena&body=`), url);
  assert.equal(body(url), start + link);
  // Everything after ? is percent-encoded: the link's # and = don't end the body.
  assert.match(url.slice(url.indexOf("&body=") + 6), /^[A-Za-z0-9%_.!~*'()-]+$/);
  const most = link + "a".repeat(1899 - url.length);
  assert.equal(reportProgramUrl(most).length, 1899);
  assert.equal(body(reportProgramUrl(most)), start + most);
  assert.equal(body(reportProgramUrl(most + "a")), start + "(please paste it here)");
});

test("transfer links: one that unpacks to more than a progress file may hold is refused as damaged", async () => {
  await assert.rejects(decodeTransfer(link("p", deflateRawSync(Buffer.alloc(50_000_001, 32)))), (e) => e instanceof TransferError && e.problem === "damaged");
});
