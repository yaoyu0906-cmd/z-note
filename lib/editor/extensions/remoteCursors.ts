import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { withAlpha } from "@/lib/collab/colors";

export interface RemoteCursorMark {
  key: string;
  anchor: number;
  head: number;
  color: string;
  name: string;
}

export const remoteCursorsKey = new PluginKey<DecorationSet>("remoteCursors");

function caretDom(mark: RemoteCursorMark): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "zn-remote-caret";
  wrap.setAttribute("contenteditable", "false");
  wrap.style.cssText = `position:relative;display:inline-block;width:0;height:1.2em;vertical-align:text-bottom;pointer-events:none;`;
  const bar = document.createElement("span");
  bar.style.cssText = `position:absolute;left:-1px;top:0;bottom:-0.15em;width:2px;border-radius:1px;background:${mark.color};`;
  const label = document.createElement("span");
  label.textContent = mark.name;
  label.style.cssText = `position:absolute;left:-1px;top:-1.35em;white-space:nowrap;font:600 10px/1.5 ui-sans-serif,system-ui,sans-serif;padding:0 4px;border-radius:3px 3px 3px 0;background:${mark.color};color:#11111b;user-select:none;`;
  wrap.append(bar, label);
  return wrap;
}

function build(doc: PMNode, marks: RemoteCursorMark[]): DecorationSet {
  const max = doc.content.size;
  const clamp = (n: number) => Math.max(0, Math.min(Math.round(n), max));
  const decorations: Decoration[] = [];
  for (const m of marks) {
    const anchor = clamp(m.anchor);
    const head = clamp(m.head);
    const from = Math.min(anchor, head);
    const to = Math.max(anchor, head);
    if (from < to) {
      decorations.push(Decoration.inline(from, to, { style: `background-color:${withAlpha(m.color, 0.3)}` }));
    }
    decorations.push(Decoration.widget(head, () => caretDom(m), { key: `${m.key}:${m.color}:${m.name}`, side: 1 }));
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * Draws other people's cursors and selections in a rich note. Positions
 * are ProseMirror positions; between updates the decorations are mapped
 * through every change, so they stay attached to the right text while
 * anyone types.
 */
export const RemoteCursors = Extension.create({
  name: "remoteCursors",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: remoteCursorsKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(remoteCursorsKey) as RemoteCursorMark[] | undefined;
            if (next) return build(tr.doc, next);
            return tr.docChanged ? set.map(tr.mapping, tr.doc) : set;
          },
        },
        props: {
          decorations(state) {
            return remoteCursorsKey.getState(state);
          },
        },
      }),
    ];
  },
});
