"use client";

import { useEffect, useMemo, useState } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";

/**
 * Markdown -> sanitized HTML for previews. DOMPurify needs a browser
 * document, so on the server (and in the first client render, to match
 * it) this is empty; the real preview appears right after the page loads.
 * Sanitizing matters: shared notes are written by other people, and raw
 * HTML in markdown must never run as script in this page.
 */
export function useMarkdownHtml(content: string): string {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return useMemo(
    () => (mounted ? DOMPurify.sanitize(marked.parse(content, { breaks: true }) as string) : ""),
    [mounted, content]
  );
}
