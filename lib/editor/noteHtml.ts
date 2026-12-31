/**
 * How to read a rich note's HTML. Reading HTML normally drops the spaces
 * at the end of a line, and with them the space someone just typed: every
 * change from another person would remove it. Text this editor wrote has no
 * line breaks outside code blocks, so its spaces are all real. A file laid
 * out by hand, with line breaks and indents, is read the normal way.
 */
export function noteParseOptions(html: string): { preserveWhitespace: boolean } {
  if (typeof document === "undefined") return { preserveWhitespace: false };
  if (!/[\r\n]/.test(html)) return { preserveWhitespace: true };
  const body = new DOMParser().parseFromString(html, "text/html").body;
  body.querySelectorAll("pre").forEach((el) => el.remove());
  return { preserveWhitespace: !/[\r\n]/.test(body.textContent ?? "") };
}
