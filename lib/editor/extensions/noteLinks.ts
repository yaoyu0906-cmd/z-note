import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";

/**
 * Shows [[Note name]] in a rich note as a link. The text itself stays
 * exactly "[[Note name]]" in the file (the same as in markdown), so links
 * survive syncing, sharing and other devices; this only draws it as a
 * link and opens it: a plain click while viewing, Ctrl/Cmd+click while
 * editing (a plain click there just places the cursor, as usual).
 */
export interface NoteLinksOptions {
  /** Read at click time, so the editor never has to be recreated. */
  onOpen: () => ((name: string) => void) | null;
  /** Whether a link leads nowhere the person can open (drawn as broken).
   *  Read when drawing; call refreshNoteLinks after it changes. */
  isMissing: () => ((name: string) => boolean) | null;
}

const RE = /\[\[([^\[\]\n]{1,120})\]\]/g;
const key = new PluginKey("noteLinks");

/** Redraws the links, e.g. after which ones are broken has changed. */
export function refreshNoteLinks(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(key, "refresh"));
}

function decorate(doc: PMNode, isMissing: ((name: string) => boolean) | null): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text || !node.text.includes("[[")) return;
    // Not inside code: there [[...]] is just text.
    if (node.marks.some((m) => m.type.name === "code")) return;
    for (const m of node.text.matchAll(RE)) {
      const from = pos + (m.index ?? 0);
      const missing = isMissing?.(m[1]) ?? false;
      decorations.push(
        Decoration.inline(from, from + m[0].length, {
          class: missing ? "zn-note-link zn-note-link-missing" : "zn-note-link",
          "data-zn-note": m[1],
          title: missing ? "No note by this name that you can open from here" : "Ctrl+click to open",
        })
      );
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const NoteLinks = Extension.create<NoteLinksOptions>({
  name: "noteLinks",

  addOptions() {
    return { onOpen: () => null, isMissing: () => null };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin({
        key,
        state: {
          init: (_, state) => decorate(state.doc, options.isMissing()),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc, options.isMissing()) : old),
        },
        props: {
          decorations(state) {
            return key.getState(state) as DecorationSet;
          },
          handleClick(view, _pos, event) {
            const el = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-zn-note]");
            if (!el) return false;
            if (view.editable && !(event.ctrlKey || event.metaKey)) return false;
            const open = options.onOpen();
            if (!open) return false;
            event.preventDefault();
            open(el.dataset.znNote ?? "");
            return true;
          },
        },
      }),
    ];
  },
});
