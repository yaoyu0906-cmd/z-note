/**
 * Checks a file or folder name typed into a "New file / New folder" box or
 * a rename box, local or cloud. Returns why it can't be used, or null if
 * it's fine. "/" and "\" would silently turn the name into a folder path
 * (a title like "<b>x</b>" became a folder "<b>x<" holding a file "b>").
 * Cloud names follow the same rules as files on this computer: a cloud
 * note can be downloaded or synced to a folder here, and Windows refuses
 * < > : " | ? *, names ending in a dot and names like CON or NUL. Letters
 * in any language, emoji, "-", "_", "(", "&" and the like are all fine.
 */
export function fileNameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if (/[\\/]/.test(trimmed)) return "A name can't contain “/” or “\\”. To put it in a folder, create it inside that folder.";
  if (trimmed === "." || trimmed === "..") return "Pick another name.";
  // Z-Note's own trash folder (lib/localTrash.ts), hidden from the file list.
  if (trimmed.toLowerCase() === ".z-note-trash") return "That name is used by Z-Note. Pick another name.";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(trimmed)) return "A name can't contain control characters.";
  const bad = trimmed.match(/[<>:"|?*]/g);
  if (bad) return `A name can't contain ${[...new Set(bad)].map((c) => `“${c}”`).join(" or ")}.`;
  if (trimmed.endsWith(".")) return "A name can't end with a dot.";
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(trimmed)) return "That name is reserved by Windows. Pick another name.";
  return null;
}

const EXTENSIONS = { md: ".md", txt: ".txt", note: ".note", canvas: ".canvas" } as const;

/** "Ideas" + Markdown -> "Ideas.md"; "Ideas.md" stays as is. */
export function withTypeExtension(name: string, type: keyof typeof EXTENSIONS): string {
  const ext = EXTENSIONS[type];
  return name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`;
}

/** `path`, or "name (2).md", "name (3).md"... when something in `taken`
 *  already has it. Capitals don't count, like on Windows. */
export function freePath(path: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((p) => p.toLowerCase()));
  if (!used.has(path.toLowerCase())) return path;
  const start = path.lastIndexOf("/") + 1;
  const dot = path.lastIndexOf(".");
  const end = dot > start ? dot : path.length;
  for (let n = 2; ; n++) {
    const candidate = `${path.slice(0, end)} (${n})${path.slice(end)}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
