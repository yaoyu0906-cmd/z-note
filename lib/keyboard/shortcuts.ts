import type { ShortcutBinding, CanvasShortcutBinding } from "@/lib/types/shortcuts";

/** New file, Quick note and the tab keys use Alt: browsers keep Ctrl+N,
 *  Ctrl+Shift+N, Ctrl+W and Ctrl+Tab for themselves. */
export const DEFAULT_SHORTCUTS: ShortcutBinding[] = [
  { id: "new-note", label: "New file", keys: "Alt+N", editable: true },
  { id: "quick-note", label: "Quick note", keys: "Alt+Q", editable: true },
  { id: "scratch-pad", label: "Scratch pad", keys: "Ctrl+Shift+S", editable: true },
  { id: "command-palette", label: "Search and commands", keys: "Ctrl+P", editable: true },
  { id: "ai-panel", label: "AI", keys: "Ctrl+K", editable: true },
  { id: "toggle-page-view", label: "Switch code and preview", keys: "Ctrl+`", editable: true },
  { id: "split-editor", label: "Split the editor", keys: "Ctrl+\\", editable: true },
  { id: "toggle-sidebar", label: "Show or hide the sidebar", keys: "Ctrl+B", editable: true },
  { id: "close-tab", label: "Close tab", keys: "Alt+W", editable: true },
  { id: "save-note", label: "Save", keys: "Ctrl+S", editable: true },
  { id: "next-tab", label: "Next tab", keys: "Alt+]", editable: true },
  { id: "prev-tab", label: "Previous tab", keys: "Alt+[", editable: true },
];

/** Defaults for Canvas's own tool/action bindings — mirrors the labels
 *  shown in CanvasToolPalette's tooltips and CanvasEditor's shortcut map,
 *  so the Settings screen, the palette tooltips, and the actual key
 *  handling in CanvasEditor can never silently drift apart. */
export const DEFAULT_CANVAS_SHORTCUTS: CanvasShortcutBinding[] = [
  { id: "tool-move", label: "Move", keys: "V", editable: true },
  { id: "tool-lasso", label: "Lasso", keys: "M", editable: true },
  { id: "tool-pan", label: "Pan", keys: "H", editable: true },
  { id: "tool-text", label: "Text", keys: "T", editable: true },
  { id: "tool-sticky", label: "Sticky note", keys: "S", editable: true },
  { id: "tool-rectangle", label: "Rectangle", keys: "R", editable: true },
  { id: "tool-ellipse", label: "Ellipse", keys: "O", editable: true },
  { id: "tool-diamond", label: "Diamond", keys: "D", editable: true },
  { id: "tool-arrow", label: "Arrow", keys: "A", editable: true },
  { id: "tool-line", label: "Line", keys: "L", editable: true },
  { id: "tool-freehand", label: "Draw", keys: "P", editable: true },
  { id: "tool-highlighter", label: "Highlighter", keys: "G", editable: true },
  { id: "tool-eraser", label: "Eraser", keys: "E", editable: true },
  { id: "tool-table", label: "Table", keys: "K", editable: true },
  { id: "tool-file-link", label: "File link", keys: "F", editable: true },
  { id: "tool-image", label: "Image", keys: "I", editable: true },
  { id: "canvas-undo", label: "Undo", keys: "Ctrl+Z", editable: true },
  { id: "canvas-redo", label: "Redo", keys: "Ctrl+Shift+Z", editable: true },
  { id: "canvas-copy", label: "Copy", keys: "Ctrl+C", editable: true },
  { id: "canvas-paste", label: "Paste", keys: "Ctrl+V", editable: true },
  { id: "canvas-duplicate", label: "Duplicate", keys: "Ctrl+D", editable: true },
  { id: "canvas-select-all", label: "Select all", keys: "Ctrl+A", editable: true },
  { id: "canvas-delete", label: "Delete", keys: "Delete", editable: true },
  { id: "canvas-zoom-in", label: "Zoom in", keys: "Ctrl+=", editable: true },
  { id: "canvas-zoom-out", label: "Zoom out", keys: "Ctrl+-", editable: true },
  { id: "canvas-reset-zoom", label: "Back to 100%", keys: "Ctrl+0", editable: true },
];
