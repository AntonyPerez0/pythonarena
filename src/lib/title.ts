import { useEffect } from "react";
import { SITE_NAME } from "./site";
import { pageTitle } from "./page-title";

/**
 * Sets the browser tab title (screen readers read it first after navigation): the page's name, and
 * what it's part of (a lesson's module), as src/lib/page-title.ts shortens them.
 */
export function useTitle(title: string | null, within?: string) {
  useEffect(() => {
    document.title = title ? pageTitle(title, within) : `${SITE_NAME}: learn Python in your browser`;
  }, [title, within]);
}
