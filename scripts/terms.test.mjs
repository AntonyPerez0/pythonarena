// Tests of the terms and privacy page's text (src/lib/terms.ts), which the app and the pre-rendered
// page share, and of the links to it. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { externalProblem, htmlIds, htmlLinks } from "./check-links.mjs";
import { TERMS_UPDATED, termsHtml } from "../src/lib/terms.ts";

const html = termsHtml("/");
const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("the page has its date, its sections, and the ids that are linked to", () => {
  assert.match(TERMS_UPDATED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  assert.ok(html.includes(`Last updated: ${TERMS_UPDATED}.`));
  for (const heading of ["Use it lawfully", "You are responsible for your code", "Programs other people share", "No warranty", "Limits of liability", "Report misuse", "Licenses", "Privacy", "Changes to these terms"]) assert.match(html, new RegExp(`<h2[^>]*>${heading}</h2>`));
  assert.ok(htmlIds(html).has("rules") && htmlIds(html).has("privacy"));
});

test("every link goes to an allowed host or a page of the site, under its base path; no email address", () => {
  for (const { href } of htmlLinks(termsHtml("/copy/"))) {
    if (href.startsWith("https://")) assert.equal(externalProblem(href), null);
    else assert.match(href, /^\/copy\/(settings|record)\/$/);
  }
  assert.doesNotMatch(html, /mailto:|[\w.]+@[\w.]+/);
});

test("the footer of the app and of the pre-rendered pages, the About page and the Playground's notice link to it", () => {
  assert.ok(source("scripts/prerender.mjs").includes('<li><a href="${link("/terms")}">${TERMS_TITLE}</a></li>'));
  for (const file of ["src/App.tsx", "src/pages/About.tsx", "src/pages/Playground.tsx"]) assert.ok(source(file).includes('<Link to="/terms/">Terms and privacy</Link>'), file);
});

test("the About page and content/README.md say which programs are adapted from the MOOC's", () => {
  for (const file of ["src/pages/About.tsx", "content/README.md"]) assert.ok(source(file).includes("Some short pygame programs in modules 54 to 58 are adapted from the MOOC's examples, with changes."), file);
});
