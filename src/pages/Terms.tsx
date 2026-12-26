// /terms/: the terms and privacy page, linked in the footer of every page. Its text is in
// src/lib/terms.ts, which the pre-rendered page (scripts/prerender.mjs) shows too.
import { TERMS_LEAD, TERMS_TITLE, termsHtml } from "../lib/terms";
import { useTitle } from "../lib/title";

const HTML = { __html: termsHtml(import.meta.env.BASE_URL) };

export default function Terms() {
  useTitle(TERMS_TITLE);
  return (
    <div className="narrow about md">
      <div className="page-head">
        <h1>{TERMS_TITLE}</h1>
        <p className="lead">{TERMS_LEAD}</p>
      </div>
      <div dangerouslySetInnerHTML={HTML} />
    </div>
  );
}
