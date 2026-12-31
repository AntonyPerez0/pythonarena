// After `vite build`: writes a real HTML page for every route into dist/, so search engines, link
// previews and browsers without JavaScript see each page's own title, description and text. The
// React app replaces the pre-rendered content when it starts. Also writes 404.html (GitHub Pages
// serves it for unknown addresses, and the app then shows the right page), sitemap.xml and robots.txt.
//
// Env: SITE_URL (default https://pythonarena.org), BASE_PATH (default /). CI sets both. The site's
// address goes into canonical links and the sitemap: scripts/check-links.mjs reads it from the home
// page and checks it in dist.
import fs from "node:fs";
import path from "node:path";
import { marked } from "marked";
import { FILE_MARK, splitFiles } from "../src/grader/files.js";
import { readOnlyBlockHtml } from "../src/components/code-blocks.ts";
import { assetHtml, parseShot, windowShotHtml } from "../src/components/window-blocks.ts";
import { CONTACT_EMAIL, CONTACT_URL } from "../src/lib/site.ts";
import { RECORD_NOTICE } from "../src/lib/record.ts";
import { TERMS_LEAD, TERMS_TITLE, termsHtml } from "../src/lib/terms.ts";
import { PRO_GUIDE_HTML, PRO_HONEST, PRO_LEAD } from "../src/lib/pro-guide.ts";
import { readProTrack } from "./pro-track/site.mjs";
import { PYTHON_DOCS_URL, KIND_LABEL, TOPICS_LEAD, aboutParts, matchCount, topicLetter } from "../src/lib/topics.ts";
import { withBase } from "../src/lib/site-links.ts";
import { pageTitle, TITLE_MAX } from "../src/lib/page-title.ts";
import { groupNextParts } from "../src/lib/group-end.ts";
import { COST_COLUMNS, INTERVIEW_HEADINGS, INTERVIEW_START, INTERVIEW_TITLE, PATTERN_COLUMNS, questions } from "../src/lib/interview.ts";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DIST = path.join(ROOT, "dist");
// Host names are case-insensitive, but canonical links should match what GitHub Pages serves (lower case).
const siteUrl = new URL(process.env.SITE_URL ?? "https://pythonarena.org");
const SITE = `${siteUrl.protocol}//${siteUrl.host.toLowerCase()}${siteUrl.pathname}`.replace(/\/$/, "");
const BASE = process.env.BASE_PATH ?? "/";
const NAME = "Python Arena";
const MOOC = "https://programming-26.mooc.fi";
const MOOC_NAME = "Python Programming MOOC 2026";
const LICENSE = "https://creativecommons.org/licenses/by-nc-sa/4.0/";
const GEN = path.join(ROOT, "src/generated");
const index = JSON.parse(fs.readFileSync(path.join(GEN, "course.json"), "utf8"));
const content = { ...index, modules: index.modules.map((m) => JSON.parse(fs.readFileSync(path.join(GEN, "modules", `${m.id}.json`), "utf8"))) };
// The projects (content/projects), whole, and where each one's file is (its page fetches it).
const projects = (index.projects ?? []).map((p) => ({ ...JSON.parse(fs.readFileSync(path.join(GEN, "projects", `${p.id}.json`), "utf8")), file: `${BASE}lessons/projects/${p.id}-${p.hash}.json` }));
// A lesson page fetches its step's lesson file (src/content/index.ts): start that at once, with the page.
const lessonFile = new Map(index.modules.flatMap((m) => m.steps.map((s) => [s.id, `${BASE}lessons/${m.id}/${s.slug}-${s.hash}.json`])));
const template = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
if (!template.includes("<!--head-->") || !template.includes("<!--app-->")) throw new Error("prerender: dist/index.html has lost its <!--head--> or <!--app--> marker");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Links to pages end with a slash (the folder address GitHub Pages serves without a redirect).
const link = (p) => BASE + p.replace(/^\//, "").replace(/^([^.?#]*[^/.?#])$/, "$1/");
const canonical = (route) => (route === "/" ? `${SITE}/` : `${SITE}${route.replace(/\/$/, "")}/`);

const LABELS = { output: "Output", input: "Input", crash: "Python stops with" };
/** A session of the interactive interpreter (```pycon), its prompts dimmed, as the page shows it (src/components/Markdown.tsx). */
const replHtml = (text) =>
  text
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => {
      const m = /^(>>>|\.\.\.)( ?)(.*)$/.exec(line);
      return m ? `<span class="tk-prompt">${esc(m[1])}</span>${m[2]}${esc(m[3])}` : `<span class="repl-out">${esc(line)}</span>`;
    })
    .join("\n");
marked.use({
  renderer: {
    code({ text, lang }) {
      // pygame lessons: an image of the site's, and a window example's last frame (the page can play it).
      const asset = lang ? /^asset\s+(\S+)$/.exec(lang) : null;
      if (asset) return assetHtml(asset[1], text, BASE);
      if (lang === "window-shot") {
        const shot = parseShot(text);
        return shot ? windowShotHtml(shot, BASE) : "";
      }
      const file = lang ? /^file\s+(\S+)$/.exec(lang) : null;
      if (file) return `<figure class="io io-file"><figcaption>The file ${esc(file[1])}</figcaption><pre><code>${esc(text)}</code></pre></figure>\n`;
      if (lang === "pycon") return `<figure class="io io-repl"><figcaption>In the Python interpreter</figcaption><pre class="code-py"><code>${replHtml(text)}</code></pre></figure>\n`;
      if (lang === "python" && new RegExp(FILE_MARK.source, "m").test(text))
        return splitFiles(text).map((f) => `<figure class="code-file"><figcaption>${esc(f.path)}</figcaption><pre class="code-py"><code>${esc(f.text.replace(/\n$/, ""))}</code></pre></figure>\n`).join("");
      if (lang === "input" && /\n$/.test(text))
        return `<figure class="io io-input"><figcaption>Input</figcaption><pre><code>${esc(text.replace(/\n$/, ""))}\n<span class="input-empty">(an empty line)</span></code></pre></figure>\n`;
      // Code to read in another language and commands for your own computer, as the page shows them.
      const other = readOnlyBlockHtml(lang, text);
      if (other) return other;
      if (lang && LABELS[lang]) return `<figure class="io io-${lang}"><figcaption>${LABELS[lang]}</figcaption><pre><code>${esc(text)}</code></pre></figure>\n`;
      return `<pre${lang === "python" ? ' class="code-py"' : ""}><code>${esc(text)}</code></pre>\n`;
    },
    codespan({ text }) {
      return `<code>${text.replace(/-&gt;/g, '<span class="nw">-&gt;</span>')}</code>`;
    },
  },
});
/** Markdown whose shallowest heading becomes <h{top}>, so the outline has no gaps. */
function md(s, top = 2) {
  // Code blocks and tables can scroll sideways, so they take the keyboard focus (as in src/components/Markdown.tsx).
  const html = marked.parse(s, { async: false }).replace(/<(pre|table)([ >])/g, '<$1 tabindex="0"$2');
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  if (!levels.length) return html;
  const shift = top - Math.min(...levels);
  return html.replace(/<(\/?)h([1-6])([\s>])/g, (_, slash, n, after) => `<${slash}h${Math.min(6, Math.max(1, Number(n) + shift))}${after}`);
}
/** Plain-text summary of Markdown, cut at a word boundary. */
function summary(text, max = 155) {
  const plain = String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*|__|\*|_|#+ /g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

const stepPath = (m, s) => `/learn/${m.id}/${s.slug}/`;
const modulePath = (m) => `/learn/${m.id}/`;
const stepCount = content.modules.reduce((n, m) => n + m.steps.length, 0);
const challengeCount = content.modules.reduce((n, m) => n + m.steps.reduce((k, s) => k + 1 + s.more.length, 0), 0);

/** The small "Extra" label of an extra module (course: extra), as src/components/ExtraTag.tsx draws it; "" for a module of the course. */
const EXTRA_TITLE = "An extra module: not part of the University of Helsinki's MOOC";
const extraTag = (m) => (m.course === "extra" ? ` <span class="extra-tag" title="${EXTRA_TITLE}">Extra</span>` : "");
/** The course names and notes, as on the app's Learn page (src/pages/Learn.tsx). */
const COURSES = [
  ["I", "Introduction to Programming", "Parts 1 to 7 of the MOOC: printing and input, variables, conditions, loops, strings, functions, lists, dictionaries, files, errors and modules."],
  ["II", "Advanced Course in Programming", "Parts 8 to 14 of the MOOC: classes and objects, encapsulation, inheritance, operator overloading, comprehensions, recursion, functional programming, regular expressions and games with pygame."],
];
/** The groups of extra modules (content/course.yaml), each a section of the course page after the MOOC's courses. */
const GROUPS = index.groups ?? [];
/** Markdown whose links to the site's pages start with / (a group's about, the interview prep page), with the base path in front. */
const siteMd = (text, top = 2) => withBase(md(text, top), BASE);
const siteInline = (text) => withBase(marked.parseInline(text, { async: false }), BASE);

function credit(m) {
  // An extra module never gets a MOOC section line, whatever course.yaml says (the content build refuses one anyway).
  if (m.course === "extra" || !m.mooc?.length) return `<p>An extra module, not part of the University of Helsinki's course. Lesson text: <a href="${LICENSE}">CC BY-NC-SA 4.0</a>.</p>`;
  const secs = m.mooc.map((s) => `<a href="${MOOC}${s.path}">${esc(s.section)} ${esc(s.title)}</a>`).join(", ");
  return `<p>This module follows ${m.mooc.length > 1 ? "sections" : "section"} ${secs} of the <a href="${MOOC}">${MOOC_NAME}</a> by Erkki Kaila, Antti Laaksonen, Matti Luukkainen and contributors (Agile Education Research group, University of Helsinki), licensed under <a href="${LICENSE}">CC BY-NC-SA 4.0</a>. The explanations and exercises here are written for Python Arena and shared under the same license. Python Arena is not affiliated with or endorsed by the University of Helsinki.</p>`;
}

const pages = [];
// Whether every planned module is written, and how many modules follow the MOOC and how many are extras.
const allLive = content.modules.length === content.plan.length;
const extraCount = content.plan.filter((m) => m.course === "extra").length;
const extraLive = content.plan.filter((m) => m.course === "extra" && m.live).length;
const moocCount = content.plan.length - extraCount;
// Every module that follows the MOOC is online, while some extra modules aren't yet (as src/pages/Home.tsx says it).
const moocLive = !allLive && content.plan.every((m) => m.course === "extra" || m.live);
const groupNames = GROUPS.map((g) => g.title).join(" and ");
const page = (route, p) => pages.push({ route, index: true, type: "website", jsonld: null, ...p });
/** The longest meta description a page gets, in characters (search results cut them at about this). */
const DESCRIPTION_MAX = 155;

// ---------------------------------------------------------------- structured data (JSON-LD)
// The course as a whole (the modules, projects and Pro Track), described in full on the home and
// course pages; lessons, projects and hub pages point to it by its @id (isPartOf). No ratings or
// reviews: the site has none.
const COURSE_ID = `${SITE}/#course`;
const LD = "https://schema.org";
const courseRef = { "@type": "Course", "@id": COURSE_ID, name: `Learn Python with ${NAME}`, url: canonical("/learn") };
const courseLd = {
  "@context": LD,
  ...courseRef,
  description: `A free, non-commercial Python course whose exercises run on real Python (CPython 3.14) in the browser, following the University of Helsinki's Python Programming MOOC, with projects and a Pro Track.`,
  provider: { "@type": "Organization", name: NAME, url: `${SITE}/` },
  isAccessibleForFree: true,
  inLanguage: "en",
  educationalLevel: "Beginner to advanced",
  teaches: ["Python programming", "Variables, conditions and loops", "Functions, lists and dictionaries", "Files and errors", "Classes and objects", "Recursion and functional programming", "Regular expressions", "Games with pygame"],
  license: LICENSE,
  isBasedOn: { "@type": "Course", name: MOOC_NAME, url: MOOC, provider: { "@type": "CollegeOrUniversity", name: "University of Helsinki" } },
  hasCourseInstance: { "@type": "CourseInstance", courseMode: "Online" },
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD", category: "Free" },
};
/** A BreadcrumbList from the home page down: [name, route] pairs, the page itself last. */
const breadcrumbs = (...trail) => ({
  "@context": LD,
  "@type": "BreadcrumbList",
  itemListElement: [[NAME, "/"], ...trail].map(([name, route], i) => ({ "@type": "ListItem", position: i + 1, name, item: canonical(route) })),
});
/** A hub page (the course, a module, the projects): a CollectionPage of the course, listing its pages as [name, route] pairs. */
const collection = (route, name, description, items) => ({
  "@context": LD,
  "@type": "CollectionPage",
  name,
  description,
  url: canonical(route),
  inLanguage: "en",
  isPartOf: { "@type": "WebSite", name: NAME, url: `${SITE}/` },
  about: courseRef,
  ...(items?.length ? { mainEntity: { "@type": "ItemList", numberOfItems: items.length, itemListElement: items.map(([n, r], i) => ({ "@type": "ListItem", position: i + 1, name: n, url: canonical(r) })) } } : {}),
});

// The MOOC parts whose modules are all online, from part 1 on (as the home page says).
const moocParts = [...new Set(content.plan.filter((m) => m.part != null).map((m) => m.part))].sort((a, b) => a - b);
const firstOpenPart = moocParts.findIndex((n) => content.plan.some((m) => m.part === n && !m.live));
const partsLive = firstOpenPart < 0 ? moocParts.length : firstOpenPart;

page("/", {
  title: `${NAME}: learn Python in your browser`,
  description: `Free Python lessons with real Python (CPython 3.14) running in your browser, following the University of Helsinki's Python Programming MOOC.`,
  jsonld: [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: NAME,
      url: SITE + "/",
    },
    courseLd,
  ],
  body: `<h1>Learn Python by writing real Python</h1>
<p>Every exercise is run by real Python (CPython 3.14, compiled to WebAssembly), inside your browser, on your own device. The lessons follow the University of Helsinki's Python Programming MOOC, from your first print to classes, recursion, regular expressions and games with pygame, with their own explanations and exercises.</p>
<p>${
    allLive
      ? `All ${content.plan.length} modules are online: ${moocCount} following the MOOC (Introduction to Programming and the Advanced Course in Programming)${extraCount ? ` and ${extraCount} extra ${extraCount === 1 ? "module" : "modules"} of Python Arena's own (${esc(groupNames)})` : ""}, with ${stepCount} steps and ${challengeCount} challenges.`
      : moocLive
        ? `All ${moocCount} modules following the MOOC are online (Introduction to Programming and the Advanced Course in Programming)${extraLive ? `, and ${extraLive} of the ${extraCount} extra modules of Python Arena's own (${esc(groupNames)})` : ""}, with ${stepCount} steps and ${challengeCount} challenges. ${extraLive ? "The other extra modules come" : `The ${extraCount} extra ${extraCount === 1 ? "module" : "modules"} of Python Arena's own (${esc(groupNames)}) come`} in later updates.`
        : `${partsLive ? `Parts 1 to ${partsLive} of the MOOC are online: ` : ""}${content.modules.length} of the ${content.plan.length} planned modules, with ${stepCount} steps and ${challengeCount} challenges. The remaining modules come in later updates.`
  }</p>
<ul>${content.modules.map((m) => `<li><a href="${link(modulePath(m))}">Module ${m.number}: ${esc(m.title)}</a>${extraTag(m)}</li>`).join("")}<li><a href="${link("/learn")}">All modules</a></li></ul>
<p>Practice: <a href="${link("/deathmatch")}">Deathmatch drills</a>, <a href="${link("/daily")}">the daily challenge</a> and <a href="${link("/placement")}">a placement quiz</a>.</p>
<p><a href="${link("/interview")}">${INTERVIEW_TITLE}</a>: interview questions to drill, the modules on data structures and algorithms, which technique fits which problem, and what Python's operations cost.</p>
<p><a href="${link("/projects")}">Projects</a>: larger programs built over several milestones.</p>
<p><a href="${link("/pro")}">Pro Track</a>: after the course, projects to build on your own computer with Python and pytest tests.</p>`,
});

const learnDescription = `The course: ${content.plan.length} modules, ${moocCount} following the University of Helsinki's Python MOOC, parts 1 to 14${extraCount ? `, and ${extraCount} extra ${extraCount === 1 ? "module" : "modules"} of Python Arena's own` : ""}. ${allLive ? "All are online." : `${content.modules.length} are online so far.`}`;
page("/learn", {
  title: pageTitle("All modules"),
  description: learnDescription,
  jsonld: [
    courseLd,
    collection("/learn", "All modules", learnDescription, content.modules.map((m) => [`Module ${m.number}: ${m.title}`, modulePath(m)])),
    breadcrumbs(["Learn", "/learn"]),
  ],
  body:
    `<h1>The course</h1><p>Python Arena follows the order and topics of the University of Helsinki's Python Programming MOOC, parts 1 to 14, with its own lessons and exercises.${allLive ? "" : " Modules that aren't written yet are listed so you can see what's coming."}</p><p><a href="${link("/projects")}">Projects</a>: larger programs built over several milestones, each after the modules it needs.</p><p><a href="${link("/pro")}">Pro Track</a>: projects for your own computer, for after the course.</p><p><a href="${link("/topics")}">Topics A to Z</a>: Python keywords, functions, methods and ideas, each with the steps that teach it.</p>` +
    [
      ...COURSES.filter(([c]) => content.plan.some((m) => m.course === c)).map(([c, name, note]) => ({ id: null, name, note: `<p>${esc(note)}</p>`, list: content.plan.filter((m) => m.course === c && m.group == null) })),
      ...GROUPS.map((g) => ({ id: `group-${g.id}`, name: g.title, note: siteMd(g.about), list: content.plan.filter((m) => m.group === g.id) })),
    ]
      .map(({ id, name, note, list }) => `<h2${id ? ` id="${id}"` : ""}>${esc(name)}</h2>${note}<ol>` + list.map((m) => `<li value="${m.number}">${m.live ? `<a href="${link(modulePath(m))}">${esc(m.title)}</a>` : `${esc(m.title)} (not written yet)`}${extraTag(m)}</li>`).join("") + `</ol>`)
      .join(""),
});

/**
 * The MOOC's last module (the end of the Advanced Course in Programming): its page points on to the groups
 * of extra modules and the Pro Track (while none of the extra modules is written, they come in later
 * updates), and a group's last module to what comes after it, as src/pages/ModulePage.tsx does.
 */
const COURSE_END = content.plan.filter((m) => m.course === "II").pop()?.id;
const PRO_NEXT = `try the Pro Track: projects for your own computer with Python and pytest. <a href="${link("/pro")}">See the Pro Track</a>`;
function courseEndNext() {
  if (!GROUPS.length) return `Next, you can <a href="${link("/projects")}">build the projects</a>, or ${PRO_NEXT}`;
  const extras = GROUPS.flatMap((g) => content.plan.filter((m) => m.group === g.id));
  const live = extras.filter((m) => m.live).length;
  const names = GROUPS.map((g, i) => `${i > 0 ? (i === GROUPS.length - 1 ? " and " : ", ") : ""}<a href="${link("/learn")}#group-${g.id}">${esc(g.title)}</a>`).join("");
  const what = `${names}, ${extras.length} extra ${extras.length === 1 ? "module" : "modules"} of Python Arena's own`;
  if (!live) return `Next come ${what}, in later updates. Until then, you can ${PRO_NEXT}`;
  return `Next, you can go on with ${what}${live < extras.length ? ` (${live} online so far)` : ""}, or ${PRO_NEXT}`;
}
const courseEnd = (m) => {
  if (m.id === COURSE_END) return `<section class="card course-end"><h2 class="h3">After the course</h2><p>This is the last module of the MOOC. ${courseEndNext()}</p></section>`;
  const g = GROUPS.find((x) => x.id === m.group);
  if (!g || content.plan.filter((x) => x.group === g.id).at(-1)?.id !== m.id) return "";
  const next = groupNextParts(g.id, index.interviewGroup).map((p) => (typeof p === "string" ? esc(p) : `<a href="${link(p.to)}">${esc(p.text)}</a>`));
  return `<section class="card course-end"><h2 class="h3">After ${esc(g.title)}</h2><p>This is the last module of ${esc(g.title)}. ${next.join("")}</p></section>`;
};
for (const m of content.modules) {
  page(modulePath(m), {
    title: pageTitle(`Module ${m.number}: ${m.title}`),
    description: summary(m.summary),
    jsonld: [
      collection(modulePath(m), `Module ${m.number}: ${m.title}`, summary(m.summary), m.steps.map((s) => [s.title, stepPath(m, s)])),
      breadcrumbs(["Learn", "/learn"], [`Module ${m.number}: ${m.title}`, modulePath(m)]),
    ],
    body: `<nav aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a></nav><p class="eyebrow">Module ${m.number}${extraTag(m)}</p><h1>${esc(m.title)}</h1><p>${esc(m.summary)}</p><h2>Steps</h2><ol>${m.steps.map((s) => `<li><a href="${link(stepPath(m, s))}">${esc(s.title)}</a></li>`).join("")}</ol>${courseEnd(m)}<aside class="credit">${credit(m)}</aside>`,
  });
  m.steps.forEach((s, i) => {
    const prev = i > 0 ? `<a href="${link(stepPath(m, m.steps[i - 1]))}">Previous: ${esc(m.steps[i - 1].title)}</a>` : "";
    const next = i + 1 < m.steps.length ? `<a href="${link(stepPath(m, m.steps[i + 1]))}">Next: ${esc(m.steps[i + 1].title)}</a>` : "";
    page(stepPath(m, s), {
      title: pageTitle(s.title, m.title),
      description: summary(s.text),
      type: "article",
      jsonld: [
        {
          "@context": "https://schema.org",
          "@type": "LearningResource",
          name: s.title,
          description: summary(s.text),
          learningResourceType: "Exercise",
          interactivityType: "active",
          isAccessibleForFree: true,
          inLanguage: "en",
          programmingLanguage: "Python",
          license: LICENSE,
          url: canonical(stepPath(m, s)),
          isPartOf: courseRef,
        },
        breadcrumbs(["Learn", "/learn"], [`Module ${m.number}: ${m.title}`, modulePath(m)], [s.title, stepPath(m, s)]),
      ],
      preload: lessonFile.get(s.id),
      // The same layout as the app's lesson page, so nothing jumps when the app takes over.
      layout: true,
      body: `<div class="step-page"><nav class="crumbs" aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › <a href="${link(modulePath(m))}">Module ${m.number}: ${esc(m.title)}</a>${extraTag(m)}</nav>
<div class="step-grid"><article class="step-text"><div class="step-count">Step ${i + 1} of ${m.steps.length}</div>
<h1>${esc(s.title)}</h1>
<div class="md">${md(s.text, 2)}</div>
<nav class="step-dots" aria-label="Steps in this module">${m.steps.map((st, k) => `<a class="dot${k === i ? " dot-cur" : ""}" href="${link(stepPath(m, st))}" aria-label="Step ${k + 1}: ${esc(st.title)}"></a>`).join("")}</nav>
<aside class="credit credit-compact">${credit(m)}</aside></article>
<section class="step-work" aria-label="Exercise"><nav class="challenges" aria-label="Challenges in this step">${[0, 1, 2].map((k) => `<span class="challenge-tab${k === 0 ? " challenge-cur" : ""}"><span class="challenge-n" aria-hidden="true">${k + 1}</span>Challenge ${k + 1}</span>`).join("")}</nav>
<section class="task-card"><div class="task-head"><h2 class="task-title">Your task</h2><span class="task-count">Challenge 1 of 3</span></div><div class="md task-body">${md(s.task, 3)}</div></section>
${s.more.map((c, k) => `<section class="task-card"><div class="task-head"><h2 class="task-title">Challenge ${k + 2}</h2></div><div class="md task-body">${md(c.task, 3)}</div></section>`).join("\n")}
<div class="step-nav">${prev} ${next}</div></section></div></div>`,
    });
  });
}

// ---------------------------------------------------------------- projects
const projectPath = (p) => `/projects/${p.id}/`;
/** "After module 20: Lists of objects", as src/components/AfterModule.tsx writes it. */
function afterModule(p) {
  const m = content.plan.find((x) => x.id === p.after);
  if (!m) return "";
  const name = `module ${m.number}: ${esc(m.title)}`;
  return `After ${m.live ? `<a href="${link(modulePath(m))}">${name}</a>` : name}`;
}
const PROJECTS_DESCRIPTION = "Larger Python programs built over several milestones, each starting from your own code of the one before. Each project comes after the modules it needs.";
page("/projects", {
  title: pageTitle("Python projects, one milestone at a time"),
  description: PROJECTS_DESCRIPTION,
  jsonld: [collection("/projects", "Projects", PROJECTS_DESCRIPTION, projects.map((p) => [p.title, projectPath(p)])), breadcrumbs(["Learn", "/learn"], ["Projects", "/projects"])],
  body: `<nav aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a></nav><h1>Projects</h1><p>Larger programs, built one milestone at a time. Each milestone starts from your own code of the one before it, so at the end you have one whole program that you wrote.</p>${
    projects.length ? `<ul>${projects.map((p) => `<li><a href="${link(projectPath(p))}">${esc(p.title)}</a> (${afterModule(p)}): ${esc(p.summary)}</li>`).join("")}</ul>` : "<p>No projects yet. They're on their way.</p>"
  }`,
});
for (const p of projects) {
  page(projectPath(p), {
    title: pageTitle(p.title, "Projects"),
    description: summary(p.summary),
    type: "article",
    jsonld: [
      {
        "@context": "https://schema.org",
        "@type": "LearningResource",
        name: p.title,
        description: summary(p.summary),
        learningResourceType: "Project",
        interactivityType: "active",
        isAccessibleForFree: true,
        inLanguage: "en",
        programmingLanguage: "Python",
        license: LICENSE,
        url: canonical(projectPath(p)),
        isPartOf: courseRef,
      },
      breadcrumbs(["Learn", "/learn"], ["Projects", "/projects"], [p.title, projectPath(p)]),
    ],
    preload: p.file,
    // The same layout as the app's project page, so nothing jumps when the app takes over.
    layout: true,
    body: `<div class="step-page project-page"><nav class="crumbs" aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › <a href="${link("/projects")}">Projects</a></nav>
<div class="step-grid"><article class="step-text"><div class="step-count"><span class="project-label">Project${p.after && afterModule(p) ? ` · ${afterModule(p)}` : ""}</span></div>
<h1>${esc(p.title)}</h1>
<div class="md">${md(p.intro, 2)}</div>
<h2 class="h3">Milestones</h2><ol class="milestones">${p.milestones.map((m) => `<li class="milestone">${esc(m.title)}</li>`).join("")}</ol></article>
<section class="step-work" aria-label="Milestone">${p.milestones.map((m, k) => `<section class="task-card"><div class="task-head"><h2 class="task-title">Milestone ${k + 1}: ${esc(m.title)}</h2></div><div class="md task-body">${md(m.task, 3)}</div></section>`).join("\n")}</section></div></div>`,
  });
}

// ---------------------------------------------------------------- the Pro Track
// The same text as src/pages/ProTrack.tsx and ProProject.tsx, from the same sources: the guide
// (src/lib/pro-guide.ts) and the projects (scripts/pro-track/site.mjs; the site build has checked them).
const pro = readProTrack(ROOT);
if (pro.problems.length) throw new Error(`prerender: the Pro Track has problems:\n  ${pro.problems.join("\n  ")}`);
const proPath = (p) => `/pro/${p.id}/`;
const PRO_SECTIONS = [
  ["build", "What you'll build"],
  ["need", "What you need"],
  ["steps", "Steps"],
  ["tests", "Run the tests"],
  ["run", "Run the program"],
  ["github", "Put it on GitHub (optional)"],
];
const PRO_CRUMBS = `<nav class="crumbs" aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › `;
const PRO_DESCRIPTION = "Projects to build on your own computer after the course, with Python, pip and pytest tests, and GitHub Actions running the tests if you like.";
page("/pro", {
  title: pageTitle("Pro Track: Python projects for your computer"),
  description: PRO_DESCRIPTION,
  jsonld: [collection("/pro", "Pro Track", PRO_DESCRIPTION, pro.projects.map((p) => [p.title, proPath(p)])), breadcrumbs(["Learn", "/learn"], ["Pro Track", "/pro"])],
  layout: true,
  body: `<div class="pro-page narrow">${PRO_CRUMBS}<span>Pro Track</span></nav><div class="page-head"><h1>Pro Track</h1><p class="lead">${esc(PRO_LEAD)}</p><p class="pro-honest">${esc(PRO_HONEST)}</p></div>
<section><h2>The projects</h2>${
    pro.projects.length
      ? `<ul class="project-list pro-list">${pro.projects.map((p) => `<li class="card project-card"><h3 class="h3"><a href="${link(proPath(p))}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p><p class="muted small">About ${esc(p.hours)} hours. A checklist of ${p.checklist.length} items to tick as you go.</p></li>`).join("")}</ul>`
      : `<p class="card">The projects are on their way.</p>`
  }</section>
<div class="md pro-guide">${PRO_GUIDE_HTML}</div></div>`,
});
pro.projects.forEach((p, k) => {
  const next = pro.projects[k + 1];
  const practice = (x) => {
    const m = content.plan.find((pm) => pm.id === x.module);
    const name = m ? `module ${m.number}: ${esc(m.title)}` : esc(x.module);
    return `<li>${esc(x.what)} (from ${m?.live ? `<a href="${link(modulePath(m))}">${name}</a>` : name})</li>`;
  };
  page(proPath(p), {
    title: pageTitle(p.title, "Pro Track"),
    description: summary(p.summary),
    type: "article",
    jsonld: [
      {
        "@context": "https://schema.org",
        "@type": "LearningResource",
        name: p.title,
        description: summary(p.summary),
        learningResourceType: "Project",
        isAccessibleForFree: true,
        inLanguage: "en",
        programmingLanguage: "Python",
        url: canonical(proPath(p)),
        isPartOf: courseRef,
      },
      breadcrumbs(["Learn", "/learn"], ["Pro Track", "/pro"], [p.title, proPath(p)]),
    ],
    layout: true,
    body: `<div class="pro-page pro-project narrow">${PRO_CRUMBS}<a href="${link("/pro")}">Pro Track</a></nav><div class="page-head"><p class="eyebrow">Pro Track project · about ${esc(p.hours)} hours</p><h1>${esc(p.title)}</h1><p class="lead">${p.summaryHtml}</p>
<p class="actions"><a class="btn btn-primary" href="${BASE}${p.zip.file}" download="${p.id}.zip">Download the project (zip, ${Math.max(1, Math.round(p.zip.bytes / 1024))} KB)</a> <a class="btn" href="${p.folder}">The folder on GitHub</a> <a class="btn" href="#checklist">Your checklist (0 of ${p.checklist.length} ticked)</a></p>
<p class="muted small">Unzip it on your computer and open its README.md. The zip isn't saved for offline use, so downloading it needs a connection. New to virtual environments and pytest? The <a href="${link("/pro")}">Pro Track page</a> shows how to set up your computer.</p></div>
<section><h2>What it practices</h2><ul class="pro-practices">${p.practices.map(practice).join("")}</ul></section>
${PRO_SECTIONS.filter(([key]) => p.sections[key])
  .map(([key, heading]) => `<section aria-labelledby="pro-${key}-h"><h2 id="pro-${key}-h">${esc(heading)}</h2><div class="md">${p.sections[key]}</div></section>`)
  .join("\n")}
<section class="card pro-checklist"><h2 id="checklist" class="h3">Your checklist</h2><ul class="pro-items">${p.checklist.map((c) => `<li><span>${c.html}</span></li>`).join("")}</ul></section>
<nav class="step-nav pro-nav" aria-label="Pro Track"><a href="${link("/pro")}">All Pro Track projects</a>${next ? `<a href="${link(proPath(next))}">Next: ${esc(next.title)}</a>` : ""}</nav></div>`,
  });
});

// The topics reference (content/topics.yaml, checked by the content build): every entry, A to Z, as
// src/pages/Topics.tsx shows it before anything is typed in its search box.
const topics = fs.existsSync(path.join(GEN, "topics.json")) ? JSON.parse(fs.readFileSync(path.join(GEN, "topics.json"), "utf8")) : [];
const moduleNumber = new Map(index.modules.map((m) => [m.id, m.number]));
const letterId = (l) => `letter-${l === "#" ? "symbols" : l}`;
const topicGroups = [];
for (const t of topics) {
  const l = topicLetter(t.term);
  if (topicGroups.at(-1)?.[0] === l) topicGroups.at(-1)[1].push(t);
  else topicGroups.push([l, [t]]);
}
const topicHtml = (t) =>
  `<li id="${esc(t.id)}" class="topic"><div class="topic-head"><h3 class="topic-term">${t.kind === "idea" || t.kind === "tool" ? esc(t.term) : `<code>${esc(t.term)}</code>`}</h3><span class="topic-kind">${KIND_LABEL[t.kind]}</span></div><p class="topic-about">${aboutParts(t.about)
    .map((x, i) => (i % 2 ? `<code>${esc(x)}</code>` : esc(x)))
    .join("")}</p><ul class="topic-links" aria-label="Where to learn ${esc(t.term)}">${t.steps
    .map((s) => `<li><a href="${link(stepPath({ id: s.module }, s))}">${esc(s.title)}</a> <span class="muted">(module ${moduleNumber.get(s.module)}, ${esc(s.moduleTitle)})</span></li>`)
    .join("")}${t.drills ? `<li><a href="${link("/deathmatch")}?topic=${encodeURIComponent(t.drills.topic)}">Drills in Deathmatch</a> <span class="muted">(topic: ${esc(t.drills.title)})</span></li>` : ""}</ul></li>`;
if (topics.length)
  page("/topics", {
    title: pageTitle("Python topics A to Z"),
    description: `${topics.length} Python keywords, functions, methods and ideas, A to Z, each in one plain line with links to the Python Arena lessons that teach it.`,
    jsonld: [
      collection("/topics", "Python topics A to Z", `${topics.length} Python keywords, functions, methods and ideas, A to Z, each with links to the lessons that teach it.`),
      breadcrumbs(["Learn", "/learn"], ["Topics A to Z", "/topics"]),
    ],
    layout: true,
    body: `<div class="topics-page narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › <span>Topics A to Z</span></nav><div class="page-head"><h1>Topics A to Z</h1><p class="lead">${esc(TOPICS_LEAD)} <a href="${PYTHON_DOCS_URL}">Python's library reference</a>.</p></div>
<div class="topics-search" role="search"><label for="topics-q">Search the topics</label><input id="topics-q" type="search" autocomplete="off" spellcheck="false" aria-describedby="topics-count"><p id="topics-count" class="muted small" role="status">${esc(matchCount(topics.length, topics.length, ""))}</p></div>
<nav class="topics-letters" aria-label="Letters"><ul>${topicGroups.map(([l]) => `<li><a href="#${letterId(l)}"${l === "#" ? ' aria-label="Operators and symbols"' : ""}>${esc(l)}</a></li>`).join("")}</ul></nav>
${topicGroups.map(([l, list]) => `<section aria-labelledby="${letterId(l)}"><h2 id="${letterId(l)}" class="topics-letter">${l === "#" ? "Operators and symbols" : l}</h2><ul class="topic-list">${list.map(topicHtml).join("")}</ul></section>`).join("\n")}</div>`,
  });
// The interview prep page (content/interview.yaml, checked by the content build), as src/pages/Interview.tsx
// shows it: the text, its group's modules (without a browser's progress), the interview drill sets.
const interview = fs.existsSync(path.join(GEN, "interview.json")) ? JSON.parse(fs.readFileSync(path.join(GEN, "interview.json"), "utf8")) : null;
if (interview) {
  const lead = (text) => (text ? `<div class="md iv-lead">${siteMd(text)}</div>` : "");
  // With the same name, roles and column names on its cells as the page's (a phone shows each row as a block).
  const table = (name, columns, rows, cls = "") =>
    `<div class="table-scroll iv-table${cls ? ` ${cls}` : ""}" tabindex="0" role="region" aria-label="${esc(name)}, table"><table role="table"><thead role="rowgroup"><tr role="row">${columns.map((c) => `<th scope="col" role="columnheader">${esc(c)}</th>`).join("")}</tr></thead><tbody role="rowgroup">${rows.map((cells) => `<tr role="row">${cells.map((c, i) => `<td role="cell" data-label="${esc(columns[i])}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const group = GROUPS.find((g) => g.id === interview.modules.group);
  const moduleItem = (m) =>
    m.live
      ? `<li class="module module-live"><a href="${link(modulePath(m))}" class="module-link"><span class="module-num" aria-hidden="true">${m.number}</span><span class="module-title"><span class="visually-hidden">Module ${m.number}: </span>${esc(m.title)}</span><span class="module-count">${content.modules.find((x) => x.id === m.id).steps.length} steps</span></a></li>`
      : `<li class="module module-planned"><span class="module-num" aria-hidden="true">${m.number}</span><span class="module-title"><span class="visually-hidden">Module ${m.number}: </span>${esc(m.title)}</span><span class="module-count">not written yet</span></li>`;
  page("/interview", {
    title: pageTitle(`Python ${INTERVIEW_TITLE.toLowerCase()}: data structures and algorithms`),
    description: summary(interview.intro),
    jsonld: breadcrumbs(["Learn", "/learn"], [INTERVIEW_TITLE, "/interview"]),
    layout: true,
    body: `<div class="interview-page narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="${link("/learn")}">Learn</a> › <span>${INTERVIEW_TITLE}</span></nav><div class="page-head"><h1>${INTERVIEW_TITLE}</h1><div class="md lead iv-intro">${siteMd(interview.intro)}</div></div>
<section aria-labelledby="iv-modules-h"><h2 id="iv-modules-h">${esc(group?.title ?? "")}</h2>${lead(interview.modules.lead)}<ol class="modules iv-modules">${content.plan.filter((m) => m.group === interview.modules.group).map(moduleItem).join("")}</ol></section>
<section aria-labelledby="iv-drills-h"><h2 id="iv-drills-h">${INTERVIEW_HEADINGS.drills}</h2>${lead(interview.drills.lead)}<ul class="iv-sets">${(index.interviewSets ?? []).map((x) => `<li><span class="iv-set-title">${esc(x.title)}</span> <span class="muted">${questions(x.drills)}</span></li>`).join("")}</ul><p><a class="btn btn-primary" href="${link(INTERVIEW_START)}">Start interview prep in Deathmatch</a></p></section>
<section aria-labelledby="iv-patterns-h"><h2 id="iv-patterns-h">${esc(INTERVIEW_HEADINGS.patterns)}</h2>${lead(interview.patterns.lead)}${table(
      INTERVIEW_HEADINGS.patterns,
      PATTERN_COLUMNS,
      interview.patterns.rows.map((r) => [siteInline(r.signal), siteInline(r.technique), `<a href="${link(stepPath({ id: r.step.module }, r.step))}">${esc(r.step.title)}</a> <span class="muted">(module ${r.step.number})</span>`]),
    )}</section>
<section aria-labelledby="iv-costs-h"><h2 id="iv-costs-h">${esc(INTERVIEW_HEADINGS.costs)}</h2>${lead(interview.costs.lead)}${table(
      INTERVIEW_HEADINGS.costs,
      COST_COLUMNS,
      interview.costs.rows.map((r) => [siteInline(r.operation), `<b class="iv-cost">${esc(r.cost)}</b>`, siteInline(r.note)]),
      "iv-costs",
    )}${lead(interview.costs.after)}</section>
<section aria-labelledby="iv-checklist-h"><h2 id="iv-checklist-h">${INTERVIEW_HEADINGS.checklist}</h2>${lead(interview.checklist.lead)}<ol class="iv-checklist">${interview.checklist.items.map((i) => `<li>${siteInline(i)}</li>`).join("")}</ol></section>
<section aria-labelledby="iv-tools-h"><h2 id="iv-tools-h">${esc(INTERVIEW_HEADINGS.tools)}</h2>${lead(interview.tools.lead)}<ul class="iv-tools">${interview.tools.modules.map((t) => `<li><h3 class="h3"><a href="${t.url}"><code>${esc(t.name)}</code></a></h3><p>${siteInline(t.about)}</p></li>`).join("")}</ul></section>
<section aria-labelledby="iv-practice-h"><h2 id="iv-practice-h">${INTERVIEW_HEADINGS.practice}</h2>${lead(interview.practice.lead)}<ul class="iv-sites">${interview.practice.sites.map((x) => `<li><a href="${x.url}">${esc(x.name)}</a>: ${siteInline(x.about)}</li>`).join("")}</ul></section></div>`,
  });
}

page("/playground", {
  title: `Python playground | ${NAME}`,
  description: "Write any Python program and run it with your own input, with real Python running in your browser. Share programs as links.",
  layout: true,
  body: `<div class="playground"><div class="page-head"><h1>Playground</h1><p class="muted">Write any Python program and run it with your own input. It runs on your device with real Python (CPython 3.14), and it's saved in this browser.</p></div></div>`,
});

// Practice pages: the text that describes them, the same as the app's first view of each.
page("/deathmatch", {
  title: `Deathmatch: Python practice drills | ${NAME}`,
  description: "Endless quick Python drills from your finished lessons: predict the output, fill the blank, spot the bug and write small programs, with spaced review.",
  layout: true,
  body: `<div class="lobby practice-page"><div class="page-head"><h1>Deathmatch</h1><p class="muted">Endless quick reps from the lessons you've finished: predict the output, fill the blank, spot the bug, will it run, pick one. Every 8th rep is a boss rep, a small program you write and run for real. Drills you miss come back more often until you know them.</p><p class="muted small">Stuck on a keyword or a method? <a href="${link("/topics")}">Topics A to Z</a> says what it is in one line and links to the step that teaches it.</p><p class="muted small">Getting ready for a coding interview? Interview prep mode is open to everyone, and the <a href="${link("/interview")}">${INTERVIEW_TITLE}</a> page has the modules on data structures and algorithms, which technique fits which problem, and what Python's operations cost.</p></div></div>`,
});
page("/daily", {
  title: `Daily Python challenge | ${NAME}`,
  description: "One Python question a day, the same for everyone. Answer it to keep your streak going.",
  layout: true,
  body: `<div class="narrow practice-page"><div class="page-head"><h1>Daily challenge</h1><p class="muted">One question a day, the same for everyone. Answer it to keep your streak going; a new one comes at midnight.</p></div></div>`,
});
page("/placement", {
  title: `Placement quiz: where to start with Python | ${NAME}`,
  description: "Already know some Python? A short quiz, one question for each module that follows the MOOC, shows where to start and which modules you can skip.",
  layout: true,
  body: `<div class="narrow"><div class="page-head"><h1>Placement quiz</h1><p>Already know some Python? Answer a few quick questions, one for each module that follows the MOOC${content.plan.every((m) => m.course === "extra" || m.live) ? "" : " written so far"}. The first one you miss shows where to start, and you can skip the modules before it.</p></div></div>`,
});

// Settings are this browser's own (theme, text size, progress): not for search engines (noindex, not in
// the sitemap), as on the other Arena sites, but saved for offline use.
page("/settings", { title: `Settings | ${NAME}`, index: false, description: "Theme, text size, the Python download, and your progress on this device: move it to another device with a transfer link, a QR code or a progress file.", body: `<h1>Settings</h1><p>Theme, text size, the Python download, and your progress. Everything here is saved in this browser only; a transfer link, a QR code or a progress file moves your progress to another device.</p>` });
// Where a transfer link opens (/transfer/#p=...): the link is read in the browser, so the page is
// the same for every link. Not for search engines (noindex, not in the sitemap), but saved for offline use.
page("/transfer", {
  title: `Move your progress | ${NAME}`,
  description: "Bring your Python Arena progress to this device from a transfer link or a progress file.",
  index: false,
  layout: true,
  body: `<div class="narrow transfer-page"><div class="page-head"><h1>Move your progress</h1><p class="muted">A transfer link from Settings opens this page on the device you're moving to. Your progress comes in only when you choose Merge or Replace.</p></div></div>`,
});
// The record page (/record/) is worked out in the browser from its saved progress, so the page is the
// same for everyone. Not for search engines (noindex, not in the sitemap), but saved for offline use.
page("/record", {
  title: `Your record | ${NAME}`,
  description: "A personal record of the Python Arena modules and projects you finished, from the progress saved in this browser. Print it or save it as a PDF.",
  index: false,
  layout: true,
  body: `<div class="narrow record-page"><div class="page-head record-screen"><h1>Your record</h1><p class="muted">What you finished in Python Arena, from the progress saved in this browser. Print it or save it as a PDF to keep it.</p></div><p class="record-notice">${esc(RECORD_NOTICE)}</p></div>`,
});
page("/about", {
  title: `About and credits | ${NAME}`,
  description: "What Python Arena is, the University of Helsinki course it follows, how Python runs in the browser, and licenses.",
  body: `<h1>About and credits</h1><p>Python Arena is a free, non-commercial site for learning Python, with real Python running in the browser. Its modules follow the order and topics of the <a href="${MOOC}">${MOOC_NAME}</a>, a free course by the University of Helsinki licensed under <a href="${LICENSE}">CC BY-NC-SA 4.0</a>. Python Arena is not affiliated with or endorsed by the University of Helsinki, MOOC.fi or the Python Software Foundation.</p><p>Contact: <a href="${CONTACT_URL}">${CONTACT_EMAIL}</a></p>`,
});
page("/terms", {
  title: `${TERMS_TITLE} | ${NAME}`,
  description: "The rules for using Python Arena, who is responsible for the code you run or share, and what happens to your data: no account, no ads, no analytics.",
  layout: true,
  body: `<div class="narrow about md"><div class="page-head"><h1>${TERMS_TITLE}</h1><p class="lead">${TERMS_LEAD}</p></div>${termsHtml(BASE)}</div>`,
});

// ---------------------------------------------------------------- write
// The header and footer as the app draws them (src/App.tsx), so the page doesn't shift when it starts.
const PY_PROMPT = `<path d="M6.5 10.5 11.5 16l-5 5.5M12.5 10.5l5 5.5-5 5.5M18.5 10.5l5 5.5-5 5.5" fill="none" stroke="#FFD43B" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"></path>`;
const MARK = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#3776AB"></rect>${PY_PROMPT}</svg>`;
const BRAND = `<a href="${link("/")}" class="brand" aria-label="Python Arena home">${MARK}<span class="brand-name">Python <b>Arena</b></span></a>`;
const HEADER = `<header class="topbar">${BRAND}<nav id="main-nav" class="nav" aria-label="Main"><a href="${link("/learn")}">Learn</a><a href="${link("/deathmatch")}">Deathmatch</a><a href="${link("/daily")}">Daily</a><a href="${link("/playground")}">Playground</a><a href="${link("/settings")}">Settings</a><a href="${link("/about")}">About</a></nav><div class="topbar-right"><a href="${link("/learn")}" class="btn btn-primary btn-sm topbar-cta">Start learning</a></div></header>`;
const REPO = "https://github.com/AntonyPerez0/pythonarena";
// The footer's row of the Arena sites, as src/components/Arenas.tsx draws it (ArenaFamily), with the
// same marks (fixed gradient ids: the static page draws each mark once).
const ARENA_MARKS = {
  cpp: `<svg class="arena-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><linearGradient id="arena-cpp-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5C6BC0"></stop><stop offset="0.55" stop-color="#3F75B8"></stop><stop offset="1" stop-color="#00599C"></stop></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#arena-cpp-g)"></rect><rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" stroke-opacity="0.25"></rect><path d="M17.6 10.1a7.2 7.2 0 1 0 0 11.8" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"></path><path d="M23.4 12.6v6.8M20 16h6.8" stroke="#fff" stroke-width="3" stroke-linecap="round"></path></svg>`,
  java: `<svg class="arena-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="#E11D21"></rect><path d="M11.5 8.8H21.5M18.6 8.8V18.4c0 3-1.7 4.8-4.4 4.8-1.9 0-3.2-.9-3.9-2.5" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"></path></svg>`,
  python: `<svg class="arena-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="#3776AB"></rect>${PY_PROMPT}</svg>`,
  rust: `<svg class="arena-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><linearGradient id="arena-rust-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F98A1F"></stop><stop offset="0.5" stop-color="#E5531A"></stop><stop offset="1" stop-color="#B7410E"></stop></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#arena-rust-g)"></rect><rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" stroke-opacity="0.22"></rect><path d="M5.2 15.4c-1.7-1.3-1.9-4-.4-5.6 1-1 2.4-1.2 3.6-.7l-1.3 2.3 2.4.4c.3 1.6-.4 3.2-1.8 3.9-.8.4-1.7.3-2.5-.3z" fill="#fff"></path><path d="M26.8 15.4c1.7-1.3 1.9-4 .4-5.6-1-1-2.4-1.2-3.6-.7l1.3 2.3-2.4.4c-.3 1.6.4 3.2 1.8 3.9.8.4 1.7.3 2.5-.3z" fill="#fff"></path><path d="M8.6 15.2l2.4 2.2M23.4 15.2l-2.4 2.2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"></path><path d="M10.2 22.2l-2 2.6M12.6 23.2l-1.2 2.8M21.8 22.2l2 2.6M19.4 23.2l1.2 2.8" stroke="#fff" stroke-width="1.5" stroke-linecap="round"></path><path d="M8.6 20.4c0-3.9 3.3-7 7.4-7s7.4 3.1 7.4 7c0 1.9-3.3 3.3-7.4 3.3s-7.4-1.4-7.4-3.3zM9.6 16.6l.4-2.2 1.6 1M11.4 14.6l.9-2.1 1.3 1.4M14 13.4l1-1.9 1 1.9M17 13.4l1.3-1.4.9 2.1M19.4 14.6l1.6-1 .4 2.2" fill="#fff" stroke="#fff" stroke-width="1" stroke-linejoin="round"></path><circle cx="13.3" cy="18.6" r="1.35" fill="#2b1206"></circle><circle cx="18.7" cy="18.6" r="1.35" fill="#2b1206"></circle><circle cx="13.7" cy="18.1" r="0.45" fill="#fff"></circle><circle cx="19.1" cy="18.1" r="0.45" fill="#fff"></circle></svg>`,
  embedded: `<svg class="arena-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><linearGradient id="arena-embedded-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#23966A"></stop><stop offset="0.55" stop-color="#14694A"></stop><stop offset="1" stop-color="#0B4532"></stop></linearGradient></defs><rect width="32" height="32" rx="8" fill="url(#arena-embedded-g)"></rect><rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fff" stroke-opacity="0.22"></rect><path d="M5.5 12.5h5M5.5 19.5h5M21.5 12.5h5M21.5 19.5h5M12.5 5.5v5M19.5 5.5v5M12.5 21.5v5M19.5 21.5v5" stroke="#F0C35A" stroke-width="2.2" stroke-linecap="round"></path><rect x="10" y="10" width="12" height="12" rx="2.4" fill="#0A0D0C" stroke="#F0C35A" stroke-width="1.8"></rect><circle cx="13.4" cy="13.4" r="1" fill="#F0C35A"></circle></svg>`,
};
const ARENAS = [
  ["cpp", "C/C++ Arena", "C and C++", "https://cpparena.com/"],
  ["java", "Java Arena", "Java", "https://javaarena.com/"],
  ["rust", "RustArena", "Rust", "https://rustarena.app/"],
  ["python", "Python Arena", "Python", "https://pythonarena.org/"],
  ["embedded", "Embedded Arena", "embedded systems", "https://embeddedarena.com/"],
];
const arenaText = (name, sub) => `<span class="arena-text"><span class="arena-name">${name}</span><span class="arena-sub">${sub}</span></span>`;
const ARENA_ROW = `<div class="arena-family"><h2>Arena sites</h2><p>Learn another language or embedded systems the same way, free.</p><ul class="arena-cards">${ARENAS.map(([id, name, language, url]) => `<li>${id === "python" ? `<div class="arena-item arena-here">${ARENA_MARKS[id]}${arenaText(name, "You're here")}</div>` : `<a class="arena-item" href="${url}">${ARENA_MARKS[id]}${arenaText(name, `Learn ${language} <span aria-hidden="true">·</span> ${new URL(url).host}`)}</a>`}</li>`).join("")}</ul></div>`;
const FOOTER = `<footer class="footer"><div class="footer-inner"><div class="footer-grid"><div class="footer-brand">${BRAND}<p>Learn Python with the real Python, running in your browser. Free and non-commercial.</p></div><div class="footer-col"><h2>Learn</h2><ul><li><a href="${link("/learn")}">All modules</a></li><li><a href="${link("/learn/printing")}">Start with module 1</a></li><li><a href="${link("/projects")}">Projects</a></li><li><a href="${link("/pro")}">Pro Track</a></li><li><a href="${link("/topics")}">Topics A to Z</a></li><li><a href="${link("/playground")}">Playground</a></li></ul></div><div class="footer-col"><h2>Practice</h2><ul><li><a href="${link("/deathmatch")}">Deathmatch</a></li><li><a href="${link("/daily")}">Daily challenge</a></li><li><a href="${link("/interview")}">Interview prep</a></li><li><a href="${link("/placement")}">Placement quiz</a></li></ul></div><div class="footer-col"><h2>Site</h2><ul><li><a href="${link("/settings")}">Settings</a></li><li><a href="${link("/about")}">About and credits</a></li><li><a href="${link("/terms")}">${TERMS_TITLE}</a></li><li><a href="${REPO}">Source on GitHub</a></li><li><a href="${REPO}/issues/new">Report a problem</a></li><li><a href="${CONTACT_URL}">Contact</a></li></ul></div></div>${ARENA_ROW}<div class="footer-bottom"><p>The course's lessons follow the order and topics of the <a href="${MOOC}">Python Programming MOOC</a> by the University of Helsinki, licensed under <a href="${LICENSE}" rel="license">CC BY-NC-SA 4.0</a>. Python Arena's lessons are shared under the same license; the site's code is MIT licensed. Python Arena is not affiliated with or endorsed by the University of Helsinki, MOOC.fi or the Python Software Foundation. "Python" is a registered trademark of the Python Software Foundation.</p><p>Your progress stays in this browser. No account, no ads, no tracking.</p></div></div></footer>`;
// The fonts are needed for the first paint: fetch them right away instead of after the CSS.
const FONTS = fs
  .readdirSync(path.join(DIST, "assets"))
  .filter((f) => f.endsWith(".woff2"))
  .map((f) => `<link rel="preload" href="${link("/assets/" + f)}" as="font" type="font/woff2" crossorigin>`);

// The picture link previews show (public/og-image.png): the home page, as a screenshot.
const OG_IMAGE = `${SITE}/og-image.png`;
const OG_IMAGE_SIZE = [1280, 640];
const OG_IMAGE_ALT = `${NAME}: learn Python by writing real Python, in your browser`;

/**
 * Cloudflare's Email Address Obfuscation (on for the site's domain) rewrites anything that looks like an
 * email address in a page's text into a link to a script, so a code sample such as
 * `git config --global user.email you@example.com` showed "[email protected]" without JavaScript.
 * It does the same to mailto: links. The site has no addresses to hide (its own contact address is meant
 * to be read): every mailto: link, whole, and every other address in the text (never in a tag) is kept as
 * written between the <!--email_off--> comments Cloudflare leaves alone. check-links.mjs checks it.
 */
const MAILTO_TAG_OR_EMAIL = /<a\s[^>]*href="mailto:[^>]*>[\s\S]*?<\/a>|<[^>]*>|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const emailOff = (html) => html.replace(MAILTO_TAG_OR_EMAIL, (m) => (m.startsWith("<") && !/^<a\s[^>]*href="mailto:/.test(m) ? m : `<!--email_off-->${m}<!--/email_off-->`));

function render(p) {
  const url = canonical(p.route);
  const head = [
    `<link rel="canonical" href="${url}">`,
    p.index ? "" : `<meta name="robots" content="noindex">`,
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:type" content="${p.type}">`,
    `<meta property="og:title" content="${esc(p.title)}">`,
    `<meta property="og:description" content="${esc(p.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${OG_IMAGE}">`,
    `<meta property="og:image:width" content="${OG_IMAGE_SIZE[0]}">`,
    `<meta property="og:image:height" content="${OG_IMAGE_SIZE[1]}">`,
    `<meta property="og:image:alt" content="${OG_IMAGE_ALT}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:image" content="${OG_IMAGE}">`,
    `<meta name="twitter:image:alt" content="${OG_IMAGE_ALT}">`,
    ...FONTS,
    ...(p.preload ? [`<link rel="preload" href="${p.preload}" as="fetch" crossorigin>`] : []),
    ...(p.jsonld ? [p.jsonld].flat().map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`) : []),
  ]
    .filter(Boolean)
    .join("\n    ");
  return template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(p.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(p.description)}" />`)
    .replace("<!--head-->", head)
    .replace("<!--app-->", `${HEADER}<main class="main${p.route === "/" ? " main-full" : ""}" id="main">${emailOff(p.layout ? p.body : `<div class="prerendered${p.route === "/" ? " container" : " narrow"} md">${p.body}</div>`)}</main>${emailOff(FOOTER)}`);
}

// Search results cut longer titles and descriptions: every page's fit, and no two pages share a title.
const tooLong = pages.flatMap((p) => [
  ...([...p.title].length > TITLE_MAX ? [`${p.route}: title of ${[...p.title].length} characters (at most ${TITLE_MAX}): ${p.title}`] : []),
  ...([...p.description].length > DESCRIPTION_MAX ? [`${p.route}: description of ${[...p.description].length} characters (at most ${DESCRIPTION_MAX}): ${p.description}`] : []),
]);
if (tooLong.length) throw new Error(`prerender: shorten these:\n  ${tooLong.join("\n  ")}`);
const titled = new Map();
for (const p of pages) titled.set(p.title, [...(titled.get(p.title) ?? []), p.route]);
const shared = [...titled].filter(([, routes]) => routes.length > 1);
if (shared.length) throw new Error(`prerender: pages with the same title:\n  ${shared.map(([t, routes]) => `${t}: ${routes.join(", ")}`).join("\n  ")}`);

for (const p of pages) {
  const dir = path.join(DIST, p.route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), render(p));
}
fs.writeFileSync(
  path.join(DIST, "404.html"),
  render({ route: "/404", title: `Page not found | ${NAME}`, description: "There's no page at this address.", index: false, type: "website", jsonld: null, body: `<h1>Page not found</h1><p>There's no page at this address. <a href="${link("/learn")}">See all modules</a>.</p>` }).replace(
    /<link rel="canonical"[^>]*>\n\s*/,
    "",
  ),
);

const indexed = pages.filter((p) => p.index).map((p) => canonical(p.route));
fs.writeFileSync(path.join(DIST, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);
// Crawlers read robots.txt only at the top of a host (RFC 9309): at the site's own domain (BASE_PATH /)
// it names the sitemap. On a github.io project page it sits at /<repo>/robots.txt, where no crawler
// looks, so the sitemap is submitted by hand there (README.md, "Deploy").
fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`prerender: ${pages.length} pages, 404.html, sitemap.xml with ${indexed.length} addresses`);
