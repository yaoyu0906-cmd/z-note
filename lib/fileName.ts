/**
 * Checks a file or folder name typed into a "New file / New folder" box or
 * a rename box. Returns why it can't be used, or null if it's fine.
 * "/" and "\" would silently turn the name into a folder path (a title
 * like "<b>x</b>" became a folder "<b>x<" holding a file "b>"), so they're
 * refused with a clear message instead. Any other character — accents,
 * Chinese, emoji, "<", ">" — is allowed.
 */
export function fileNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if (/[\/]/.test(trimmed)) return "A name can't contain “/” or “\”. To put it in a folder, create it inside that folder.";
  if (trimmed === "." || trimmed === "..") return "Pick another name.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(trimmed)) return "A name can't contain control characters.";
  return null;
}

const EXTENSIONS = { md: ".md", txt: ".txt", note: ".note", canvas: ".canvas" } as const;

/** "Ideas" + Markdown -> "Ideas.md"; "Ideas.md" stays as is. */
export function withTypeExtension(name: string, type: keyof typeof EXTENSIONS): string {
  const ext = EXTENSIONS[type];
  return name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`;
}
