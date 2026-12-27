// Tests of the terms and privacy page's text (src/lib/terms.ts), which the app and the pre-rendered
// page share, and of the links to it. Run: npm run test:unit
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { externalProblem, htmlIds, htmlLinks } from "./check-links.mjs";
import { CONTACT_EMAIL, CONTACT_URL, REPO_URL } from "../src/lib/site.ts";
import { TERMS_UPDATED, termsHtml } from "../src/lib/terms.ts";

const html = termsHtml("/");
const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("the page has its date, its sections, and the ids that are linked to", () => {
  assert.match(TERMS_UPDATED, /^\d{1,2} [A-Z][a-z]+ \d{4}$/);
  assert.ok(html.includes(`Last updated: ${TERMS_UPDATED}.`));
  for (const heading of ["Use it lawfully", "You are responsible for your code", "Programs other people share", "No warranty", "Limits of liability", "Report misuse", "Licenses", "Privacy", "Changes to these terms"]) assert.match(html, new RegExp(`<h2[^>]*>${heading}</h2>`));
  for (const id of ["rules", "report", "privacy"]) assert.ok(htmlIds(html).has(id), id);
});

test("the page says that the site asks before the first run, and that the answer is saved", () => {
  assert.ok(html.includes("By using it you agree to these terms. Before your first run of code here, the site also asks you to accept them. If you don't agree with them, please don't use the site."));
  assert.ok(html.includes("the code you write and whether you accepted the terms, and when, are saved in this browser's storage only."));
});

test("every link goes to an allowed host or a page of the site, under its base path, or to the contact address, the only one on it", () => {
  for (const { href } of htmlLinks(termsHtml("/copy/"))) {
    if (href.startsWith("mailto:")) assert.equal(href, CONTACT_URL);
    else if (href.startsWith("https://")) assert.equal(externalProblem(href), null);
    else assert.match(href, /^\/copy\/(settings|record)\/$/);
  }
  assert.deepEqual([...new Set(html.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g))], [CONTACT_EMAIL]);
});

test("misuse and privacy questions go to the contact address, lesson mistakes and security problems to GitHub", () => {
  const section = (id) => html.split(`<h2 id="${id}">`)[1].split("<h2")[0];
  const link = `<a href="${CONTACT_URL}">${CONTACT_EMAIL}</a>`;
  assert.ok(section("report").includes(`please email ${link}`));
  assert.ok(section("report").includes(`href="${REPO_URL}/issues/new"`) && section("report").includes(`href="${REPO_URL}/security/advisories/new"`));
  assert.ok(section("privacy").includes(`If you email ${link}`) && section("privacy").includes(`Questions about privacy: email ${link}.`));
});

test("the privacy section says what emails are used for, how long they are kept, and what their senders can ask for", () => {
  const privacy = html.split('<h2 id="privacy">')[1].split("<h2")[0];
  for (const text of [
    "What you send is used only to answer you and deal with your report.",
    "The legal basis is the author's legitimate interest in running the site safely and answering people.",
    "Emails are deleted within 12 months after the matter is closed, unless the law or an ongoing dispute requires keeping them longer.",
    "You can ask to see or delete your emails at any time.",
    "If you live in the EU, the EEA or the UK, you can also complain to your data protection authority.",
  ]) assert.ok(privacy.includes(text), text);
});

test("the footer of the app and of the pre-rendered pages has the contact link, and the About page the address", () => {
  assert.ok(source("scripts/prerender.mjs").includes('<li><a href="${CONTACT_URL}">Contact</a></li>'));
  assert.ok(source("src/App.tsx").includes("<a href={CONTACT_URL}>Contact</a>"));
  assert.ok(source("src/pages/About.tsx").includes("Contact: <a href={CONTACT_URL}>{CONTACT_EMAIL}</a>"));
});

test("the footer of the app and of the pre-rendered pages, the About page and the Playground's notice link to it", () => {
  assert.ok(source("scripts/prerender.mjs").includes('<li><a href="${link("/terms")}">${TERMS_TITLE}</a></li>'));
  for (const file of ["src/App.tsx", "src/pages/About.tsx", "src/pages/Playground.tsx"]) assert.ok(source(file).includes('<Link to="/terms/">Terms and privacy</Link>'), file);
});

test("changes apply from the date at the top, and the page says which law applies", () => {
  const changes = html.split("<h2>Changes to these terms</h2>")[1];
  assert.ok(changes.includes('These terms can change. Changes apply from the "Last updated" date at the top, not to anything before it.'));
  assert.ok(changes.includes("The laws of the State of California, United States, apply to these terms, except where consumer protection laws of the place you live must apply instead."));
});

test("the About page and content/README.md say which programs are adapted from the MOOC's", () => {
  for (const file of ["src/pages/About.tsx", "content/README.md"]) assert.ok(source(file).includes("Some short pygame programs in modules 54 to 58 are adapted from the MOOC's examples, with changes."), file);
});
