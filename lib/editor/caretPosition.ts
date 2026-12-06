/**
 * Textareas don't expose a selection Range the way contentEditable does,
 * so there's no native getBoundingClientRect() for "where is the current
 * selection on screen". This clones the textarea's relevant CSS onto a
 * hidden mirror <div>, inserts a marker <span> at the target character
 * offset, and reads that span's position — the standard technique used by
 * libraries like textarea-caret-position, reimplemented here directly to
 * avoid adding a dependency for one small utility.
 */

const MIRRORED_PROPERTIES: (keyof CSSStyleDeclaration)[] = [
  "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize", "fontSizeAdjust",
  "lineHeight", "fontFamily", "textAlign", "textTransform", "textIndent",
  "textDecoration", "letterSpacing", "wordSpacing", "tabSize", "whiteSpace", "wordWrap",
];

export function getTextareaSelectionRect(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number
): DOMRect | null {
  const div = document.createElement("div");
  const style = getComputedStyle(textarea);

  for (const prop of MIRRORED_PROPERTIES) {
    // @ts-expect-error — indexing CSSStyleDeclaration with a mixed key set
    div.style[prop] = style[prop];
  }

  div.style.position = "absolute";
  div.style.visibility = "hidden";
  div.style.whiteSpace = "pre-wrap";
  div.style.wordWrap = "break-word";
  div.style.top = "0";
  div.style.left = "-9999px";

  const value = textarea.value;
  const before = document.createTextNode(value.substring(0, start));
  const marker = document.createElement("span");
  marker.textContent = value.substring(start, end) || "\u200b";
  const after = document.createTextNode(value.substring(end));

  div.appendChild(before);
  div.appendChild(marker);
  div.appendChild(after);
  document.body.appendChild(div);

  const markerRect = marker.getBoundingClientRect();
  const divRect = div.getBoundingClientRect();
  const textareaRect = textarea.getBoundingClientRect();

  document.body.removeChild(div);

  // Translate the mirror div's local coordinates into real viewport
  // coordinates by anchoring to the textarea's own position, adjusted for
  // its current scroll offset.
  const top = textareaRect.top + (markerRect.top - divRect.top) - textarea.scrollTop;
  const left = textareaRect.left + (markerRect.left - divRect.left) - textarea.scrollLeft;

  if (top < textareaRect.top - 200 || top > textareaRect.bottom + 200) return null; // scrolled far off

  return new DOMRect(left, top, markerRect.width, markerRect.height);
}
