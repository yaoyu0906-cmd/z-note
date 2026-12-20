import { fileNameProblem } from "@/lib/fileName";

/**
 * Names and starting text for the quick-capture files (Quick Notes, Daily
 * Notes, To-do). All paths are relative to the workspace root, and every
 * date comes from the computer's own clock at the moment of the press.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" from the local date (never UTC, so 23:30 stays "today"). */
export function localDateStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const DAILY_NOTES_FOLDER = "Daily Notes";

export function dailyNotePath(d: Date): string {
  return `${DAILY_NOTES_FOLDER}/Daily Note - ${localDateStamp(d)}.md`;
}

export function dailyNoteContent(d: Date): string {
  return `# Daily Note - ${localDateStamp(d)}\n\n`;
}

export const TODO_PATH = "To-do.md";
export const TODO_CONTENT = "# To-do\n\n- [ ] ";

export const QUICK_NOTES_FOLDER = "Quick Notes";

const MAX_QUICK_NAME = 60;

/**
 * File name (without extension) for a Quick Note: its first line, with the
 * characters a file name can't hold removed. Falls back to
 * "Quick note YYYY-MM-DD HH-MM" when nothing usable is left.
 */
export function quickNoteBaseName(text: string, now: Date): string {
  const firstLine = text.split(/\r?\n/)[0] ?? "";
  // eslint-disable-next-line no-control-regex
  let name = firstLine.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "").trim();
  name = name.replace(/[. ]+$/, "");
  name = name.slice(0, MAX_QUICK_NAME).trim().replace(/[. ]+$/, "");
  if (!name || fileNameProblem(name) !== null) {
    return `Quick note ${localDateStamp(now)} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
  }
  return name;
}

export const DAILY_HINT = "Write anything. Type [[ to link a note, like [[To-do]].";
export const TODO_HINT = "Add a task. Type [[ to link a note.";

const DAILY_PATH_RE = /^Daily Notes\/Daily Note - (\d{4}-\d{2}-\d{2})\.md$/;

/**
 * The faint tip shown in a fresh Daily Note or To-do. Only while the file
 * is exactly what its template made; it is drawn by the editor and never
 * saved into the file.
 */
export function templateHint(path: string, content: string): string | null {
  const daily = DAILY_PATH_RE.exec(path);
  if (daily) return content === `# Daily Note - ${daily[1]}\n\n` ? DAILY_HINT : null;
  if (path === TODO_PATH) return content === TODO_CONTENT ? TODO_HINT : null;
  return null;
}
