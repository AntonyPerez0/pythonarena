// The "Terms and privacy" page's text (/terms/): the same in the app (src/pages/Terms.tsx) and in the
// pre-rendered page (scripts/prerender.mjs), so the two never differ. Change TERMS_UPDATED whenever the
// text changes. A change that matters to people raises TERMS_VERSION too (agree.ts), which asks everyone
// to accept the terms again before their next run.
import { CONTACT_EMAIL, CONTACT_URL, REPO_URL } from "./site.ts";

export const TERMS_TITLE = "Terms and privacy";
export const TERMS_LEAD = "The rules for using Python Arena, and what happens to your data.";
export const TERMS_UPDATED = "27 December 2026";

const ext = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}<span class="visually-hidden"> (opens in a new tab)</span></a>`;

const email = `<a href="${CONTACT_URL}">${CONTACT_EMAIL}</a>`;

/** The page's text after its heading, for a site at this base path. #rules, #report and #privacy are linked to. */
export function termsHtml(base: string): string {
  const page = (path: string, text: string) => `<a href="${base}${path}">${text}</a>`;
  return `<p>Last updated: ${TERMS_UPDATED}.</p>
<p>Python Arena is a free learning site run by one person, Antony Perez. By using it you agree to these terms. Before your first run of code here, the site also asks you to accept them. If you don't agree with them, please don't use the site.</p>

<h2 id="rules">Use it lawfully</h2>
<p>Python Arena is for learning to program. Don't use it, or links to it, to:</p>
<ul>
<li>attack, damage, overload or break into any computer, account, network or website;</li>
<li>make or spread malware;</li>
<li>deceive, threaten or harass anyone, or collect passwords or personal details;</li>
<li>break the law, or someone's copyright or other rights.</li>
</ul>
<p>Only test security on systems you own or have clear permission to test.</p>

<h2>You are responsible for your code</h2>
<p>You are responsible for the code you write, run, copy or share, and for what it does, here or anywhere else.</p>
<p>Programs run inside your own browser, on your own device. Python Arena has no server that runs them, and it doesn't receive or check them, unless you put one in a problem report or an email to the author. The Pro Track's projects run on your own computer.</p>

<h2>Programs other people share</h2>
<p>A Playground link carries its program inside the link itself. Python Arena doesn't receive, store or check the programs people share, unless someone reports one, and it doesn't endorse them. Whoever makes a link is responsible for what is in it. Read a shared program before you run it, and don't type passwords or personal details into it.</p>

<h2>No warranty</h2>
<p>Python Arena is provided as is, without warranty of any kind. Lessons, checks and explanations can contain mistakes, and the site can change or stop at any time. It isn't professional advice, and ${page("record/", "the record")} you can print here is not a certificate or a recognized qualification and is not verified by anyone.</p>

<h2>Limits of liability</h2>
<p>As far as the law allows, the author of Python Arena isn't liable for any loss or damage that comes from using the site, from not being able to use it, or from code that you or other people write, run or share. Nothing here limits liability that the law doesn't allow to be limited. If part of these terms doesn't apply where you live, the rest still does.</p>

<h2 id="report">Report misuse</h2>
<p>If you see a link or program that breaks these rules, or something here that you believe infringes your copyright, please email ${email}. Say what it does and where you found it, and include the link. Your email is private, unlike a GitHub issue. Python Arena can't delete a shared program, because it lives inside its link, so please also report it wherever the link was posted.</p>
<p>For a mistake in a lesson, use ${ext(`${REPO_URL}/issues/new`, "Report a problem")}. Those reports are public.</p>
<p>Found a security problem in the site itself? Report it ${ext(`${REPO_URL}/security/advisories/new`, "privately on GitHub")} or by email.</p>

<h2>Licenses</h2>
<p>These terms don't take away any rights that the licenses of the site's code or lessons give you: ${ext(`${REPO_URL}/blob/main/LICENSE`, "the code's license")} (MIT), ${ext(`${REPO_URL}/blob/main/content/LICENSE`, "the lessons' license")} (CC BY-NC-SA 4.0) and ${ext(`${REPO_URL}/blob/main/THIRD_PARTY_NOTICES.md`, "third-party notices")}.</p>

<h2 id="privacy">Privacy</h2>
<p>No account, no ads, no analytics. Your progress, your settings, the code you write and whether you accepted the terms, and when, are saved in this browser's storage only. The site's pages and Python itself are kept in the browser's cache, so they work offline. Deleting this site's data in your browser's settings deletes all of it.</p>
<p>The site is hosted on GitHub Pages and delivered through Cloudflare. As with any website, they receive your IP address and your browser's name and version when it loads a page, and use them to deliver and protect the site: see ${ext("https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement", "GitHub's")} and ${ext("https://www.cloudflare.com/privacypolicy/", "Cloudflare's")} privacy statements.</p>
<p>On a challenge or a drill, "Report a problem" opens GitHub with what you were on, your code, your last result and your browser's name and version filled in, so GitHub receives them when you open the link. Elsewhere it opens an empty report. A report you submit there is public: take out anything personal first.</p>
<p>If you email ${email}, the author receives your address and what you write. Cloudflare forwards the message to the author's inbox. "Report this program", on a program someone shared, starts such an email with the program's link filled in, if the link is short enough. Nothing is sent until you send it.</p>
<p>What you send is used only to answer you and deal with your report. The legal basis is the author's legitimate interest in running the site safely and answering people. Emails are deleted within 12 months after the matter is closed, unless the law or an ongoing dispute requires keeping them longer. You can ask to see or delete your emails at any time. If you live in the EU, the EEA or the UK, you can also complain to your data protection authority.</p>
<p>To continue on another device, ${page("settings/", "Settings")} makes a transfer link, a QR code or a progress file that carries your progress (and your code if you choose) to the other browser, which shows what would change before anything is imported. Python Arena has no server and doesn't keep a copy.</p>
<p>${page("record/", "Your record")} lists the modules and projects finished in this browser, with their dates, and prints or saves as a PDF. It is made from this browser's progress only. You can type a name on it if you like: the name stays in this browser and isn't put in transfer links or files.</p>
<p>Python Arena isn't aimed at children under 13. Apart from that optional name, it doesn't ask anyone for personal details.</p>
<p>Questions about privacy: email ${email}.</p>

<h2>Changes to these terms</h2>
<p>These terms can change. Changes apply from the "Last updated" date at the top, not to anything before it. The laws of the State of California, United States, apply to these terms, except where consumer protection laws of the place you live must apply instead.</p>`;
}
