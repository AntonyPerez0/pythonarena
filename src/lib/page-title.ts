// Page titles, the same in the browser tab (src/lib/title.ts) and in the pre-rendered pages
// (scripts/prerender.mjs). Search results cut a title at about 60 characters, so a long one drops
// its least useful parts first: the site's name, then what it's part of (a lesson's module).
import { SITE_NAME } from "./site.ts";

/** The longest title a page gets, in characters. */
export const TITLE_MAX = 60;

const length = (s: string) => [...s].length;

/** The title of a page about `name`, part of `within` (a lesson's module, "Projects"), no longer than TITLE_MAX. */
export function pageTitle(name: string, within?: string): string {
  const options = [...(within ? [`${name} · ${within} | ${SITE_NAME}`, `${name} · ${within}`] : []), `${name} | ${SITE_NAME}`, name];
  const fits = options.find((t) => length(t) <= TITLE_MAX);
  if (fits) return fits;
  const cut = [...name].slice(0, TITLE_MAX - 1).join("");
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), TITLE_MAX / 2)).trimEnd()}…`;
}
