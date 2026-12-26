// Where the project lives. Reports, the footer and canonical links use these.
export const REPO = "AntonyPerez0/pythonarena";
export const REPO_URL = `https://github.com/${REPO}`;
export const SITE_NAME = "Python Arena";
/** Where abuse, copyright and private matters go: the only email address on the site. */
export const CONTACT_EMAIL = "contact@pythonarena.org";
export const CONTACT_URL = `mailto:${CONTACT_EMAIL}`;
export const MOOC_URL = "https://programming-26.mooc.fi";
/** The MOOC's name, as its pages give it. */
export const MOOC_NAME = "Python Programming MOOC 2026";
export const MOOC_LICENSE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

export type ReportInfo = {
  /** What the learner was on, for example "Lesson step". */
  kind: string;
  /** Short name for the issue title. */
  title: string;
  /** Stable id (step id and challenge number). */
  id: string;
  /** Page address inside the site, if there is one. */
  path?: string;
  code?: string;
  /** The latest result, for example "2 of 3 tests failed". */
  result?: string;
};

/** A link that opens a pre-filled GitHub issue. Long code is cut so the address stays within browser limits. */
export function reportUrl(r: ReportInfo): string {
  const code = r.code ? (r.code.length > 3500 ? r.code.slice(0, 3500) + "\n# ...cut..." : r.code) : "";
  const page = r.path ? new URL(import.meta.env.BASE_URL + r.path.replace(/^\//, ""), location.origin).href : "";
  const body = [
    `**${r.kind}:** ${r.title}`,
    `**ID:** \`${r.id}\``,
    page ? `**Page:** ${page}` : "",
    "",
    "**What went wrong?**",
    "<!-- For example: my correct answer was marked wrong, a hint is confusing, a typo, the explanation is unclear. -->",
    "",
    "",
    r.result ? `**Last result:** ${r.result}` : "",
    code ? "**My code:**\n```python\n" + code.replace(/\n$/, "") + "\n```" : "",
    "",
    `<sub>Browser: ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}</sub>`,
  ]
    .filter((l, i, a) => l !== "" || a[i - 1] !== "")
    .join("\n");
  const q = new URLSearchParams({ title: `[${r.kind}] ${r.title}`, body });
  return `${REPO_URL}/issues/new?${q.toString()}`;
}

/** The longest mailto: address made: some browsers and email apps cut or refuse longer ones. */
const MAX_MAILTO = 1900;

/** A link that starts an email reporting the shared program this share link opens. The link is put in when it fits. */
export function reportProgramUrl(link: string): string {
  const url = (shown: string) => {
    const body = ["What does this program do that it shouldn't?", "", "Where did you find the link?", "", "The link:", shown].join("\r\n");
    return `${CONTACT_URL}?subject=${encodeURIComponent(`Report a shared program on ${SITE_NAME}`)}&body=${encodeURIComponent(body)}`;
  };
  const full = url(link);
  return full.length < MAX_MAILTO ? full : url("(please paste it here)");
}
