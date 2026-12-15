"use client";

/**
 * "Export as PDF": prints a copy of what's on screen through the browser's
 * own print dialog ("Save as PDF"). The copy uses the app's own
 * stylesheets and the current theme (dark mode included), so the PDF
 * looks the same as the note does in Z-Note: same fonts, colors and
 * background. Nothing leaves the browser.
 */

/** The background actually showing behind an element (its first
 *  non-transparent ancestor). */
export function visibleBackground(el: Element | null): string {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const bg = getComputedStyle(node).backgroundColor;
    if (bg && bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return getComputedStyle(document.body).backgroundColor || "#ffffff";
}

function copyStyles(target: Document) {
  for (const el of Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))) {
    target.head.appendChild(target.importNode(el, true));
  }
}

async function stylesReady(doc: Document) {
  const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  await Promise.all(
    links.map(
      (l) =>
        new Promise<void>((resolve) => {
          if (l.sheet) return resolve();
          l.addEventListener("load", () => resolve(), { once: true });
          l.addEventListener("error", () => resolve(), { once: true });
          setTimeout(resolve, 3000);
        })
    )
  );
  try {
    await doc.fonts.ready;
  } catch {
    // Fonts API unavailable: print with what's loaded.
  }
  // Images (rich notes) need to be decoded before printing.
  await Promise.all(
    Array.from(doc.images).map((img) =>
      img.complete ? Promise.resolve() : new Promise<void>((r) => ((img.onload = img.onerror = () => r()), setTimeout(r, 3000)))
    )
  );
}

/** A file name (and print-dialog title) from a note name. */
function safeTitle(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Z-Note";
}

/**
 * Prints `bodyHtml` (markup copied from the app, already safe: it comes
 * from the live editor or the sanitized preview) on pages whose
 * background is `background`.
 *  - "document": normal A4 pages; the content flows across pages, with
 *    the same margins on every page.
 *  - { width, height }: one page exactly that size (a canvas board).
 */
export async function printToPdf(opts: {
  title: string;
  bodyHtml: string;
  background: string;
  page: "document" | { width: number; height: number };
}) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write("<!DOCTYPE html><html><head></head><body></body></html>");
  doc.close();
  doc.title = safeTitle(opts.title);
  doc.documentElement.className = document.documentElement.className; // "dark" etc.
  doc.body.className = document.body.className;
  copyStyles(doc);

  const pageCss =
    opts.page === "document"
      ? `@page { size: A4; margin: 0; }
         .zn-print-table { width: 100%; border-collapse: collapse; }
         .zn-print-table td { padding: 0 56px; }
         .zn-print-space { height: 44px; }`
      : `@page { size: ${Math.ceil(opts.page.width)}px ${Math.ceil(opts.page.height)}px; margin: 0; }
         body > svg { display: block; width: 100vw !important; height: 100vh !important; }
         html, body { overflow: hidden !important; }`;
  const style = doc.createElement("style");
  style.textContent = `
    html, body { background: ${opts.background} !important; margin: 0; padding: 0; height: auto !important; overflow: visible !important;
      -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .zn-print-content, .zn-print-content * { overflow: visible !important; max-height: none !important; }
    .zn-print-content [contenteditable] { caret-color: transparent; }
    ${pageCss}`;
  doc.head.appendChild(style);

  // For documents, a table whose empty header/footer rows repeat on every
  // printed page gives each page the same top and bottom margin while the
  // background still covers the whole page.
  doc.body.innerHTML =
    opts.page === "document"
      ? `<table class="zn-print-table"><thead><tr><td><div class="zn-print-space"></div></td></tr></thead>
         <tfoot><tr><td><div class="zn-print-space"></div></td></tr></tfoot>
         <tbody><tr><td><div class="zn-print-content">${opts.bodyHtml}</div></td></tr></tbody></table>`
      : opts.bodyHtml;

  await stylesReady(doc);
  const cleanup = () => setTimeout(() => iframe.remove(), 500);
  win.addEventListener("afterprint", cleanup, { once: true });
  win.focus();
  win.print();
  // Some browsers don't fire afterprint for an iframe; print() blocks
  // until the dialog closes in those, so clean up afterwards either way.
  setTimeout(cleanup, 60_000);
}

/** The color a Tailwind background class (e.g. "bg-paper dark:bg-paperDark")
 *  has right now, in the current theme. */
export function themeBackground(className: string): string {
  const probe = document.createElement("div");
  probe.className = className;
  probe.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px";
  document.body.appendChild(probe);
  const bg = visibleBackground(probe);
  probe.remove();
  return bg;
}

/** A copy of an element's markup as it looks right now, including what
 *  was typed into text boxes (which the markup alone leaves out). */
export function snapshotHtml(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  const live = el.querySelectorAll("textarea, input");
  const copies = clone.querySelectorAll("textarea, input");
  live.forEach((field, i) => {
    const copy = copies[i];
    if (!copy) return;
    if (field instanceof HTMLTextAreaElement) copy.textContent = field.value;
    else if (field instanceof HTMLInputElement) {
      if (field.type === "checkbox" || field.type === "radio") {
        if (field.checked) copy.setAttribute("checked", "");
        else copy.removeAttribute("checked");
      } else copy.setAttribute("value", field.value);
    }
  });
  // The page has its own scroll positions; in the PDF everything is shown.
  clone.querySelectorAll("[contenteditable]").forEach((n) => n.setAttribute("contenteditable", "false"));
  return clone.outerHTML;
}

/**
 * The canvas board as one picture: every element, framed to fit (not
 * just the part on screen), without the grid, selection box or handles.
 * Returns null for an empty board.
 */
export function canvasSnapshot(
  svg: SVGSVGElement,
  bounds: { x: number; y: number; width: number; height: number } | null
): { html: string; width: number; height: number } | null {
  if (!bounds) return null;
  const pad = 40;
  const vb = { x: bounds.x - pad, y: bounds.y - pad, w: bounds.width + pad * 2, h: bounds.height + pad * 2 };
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("[data-zn-ui]").forEach((n) => n.remove());
  clone.querySelector("[data-zn-world]")?.removeAttribute("transform");
  clone.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  clone.setAttribute("preserveAspectRatio", "xMidYMid meet");
  clone.removeAttribute("style");
  clone.removeAttribute("tabindex");
  // Very large boards get a smaller page; the picture scales with it.
  const scale = Math.min(1, 4000 / Math.max(vb.w, vb.h));
  return { html: clone.outerHTML, width: vb.w * scale, height: vb.h * scale };
}
