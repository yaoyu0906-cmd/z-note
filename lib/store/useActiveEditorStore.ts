import { create } from "zustand";
import { useTabsStore } from "@/lib/store/useTabsStore";

/**
 * Registry of save functions, one per currently-mounted editor (keyed by
 * note id) — with Split Editor open, two editors can be mounted at once,
 * so a single overwritable slot would mean Ctrl+S/"Save Note" only ever
 * saved whichever one registered last. Keying by note id lets every
 * mounted editor register independently, and triggerSave() saves all of
 * them, which is also the full, correct meaning of "every unsaved note"
 * here — a tab that isn't currently mounted has no live in-memory edits
 * to save; its last save already reflects everything it has.
 *
 * registerSave wraps the given function so every save — however it's
 * triggered (Ctrl+S, autosave, the close-tab dialog) — toggles the tab's
 * isSaving flag around the call, in one place, rather than every editor
 * needing to manage that itself. That flag (plus useDraftStore's dirty
 * tracking, mirrored onto the tab via useTabsStore.setDirty) is what
 * drives the tab bar's save-status dot.
 */
export interface SaveOptions {
  /** True for autosave ticks. A background save never queues a follow-up
   *  behind one that's already running — the next tick simply picks up
   *  whatever is still unsaved. */
  background?: boolean;
}

type SaveFn = (opts?: SaveOptions) => Promise<void>;

interface ActiveEditorState {
  saveFns: Record<string, SaveFn>;
  /** Registers an editor's save and returns the function that removes
   *  that same registration (call it when the editor goes away). */
  registerSave: (key: string, fn: () => void | Promise<void>) => () => void;
  triggerSave: () => void;
}

/** Every live registration per note, newest last. The same note can be
 *  open in both split panes at once; when one of those editors goes away
 *  (its pane switches to another note) the other must keep its save, so
 *  removing one registration never removes the other's. saveFns[key] is
 *  always the newest registration that's still there. */
const registrations: Record<string, SaveFn[]> = {};

export const useActiveEditorStore = create<ActiveEditorState>((set, get) => ({
  saveFns: {},
  registerSave: (key, fn) => {
    const wrapped = wrapSave(key, fn);
    (registrations[key] ??= []).push(wrapped);
    set((state) => ({ saveFns: { ...state.saveFns, [key]: wrapped } }));
    return () => {
      const list = (registrations[key] ?? []).filter((f) => f !== wrapped);
      if (list.length) registrations[key] = list;
      else delete registrations[key];
      set((state) => {
        const next = { ...state.saveFns };
        if (list.length) next[key] = list[list.length - 1];
        else delete next[key];
        return { saveFns: next };
      });
    };
  },
  triggerSave: () => {
    Object.values(get().saveFns).forEach((fn) => void fn());
  },
}));

function wrapSave(key: string, fn: () => void | Promise<void>): SaveFn {
  // One save at a time per note, with no lost updates:
  //  - while a save is running, an autosave tick does nothing (no
  //    overlapping requests; the next tick catches up);
  //  - an explicit save (Ctrl+S, the close-tab dialog) asks for one
  //    more pass once the current one finishes, because the person
  //    may have typed since it started, and the promise it gets back
  //    only resolves after that follow-up too — so "Save and close"
  //    never closes over text that hasn't actually been saved.
  // Each pass reads the editor's *current* content when it starts
  // (see the editors' registerSave callbacks), so a follow-up always
  // saves the newest text rather than replaying an old snapshot.
  let running: Promise<void> | null = null;
  let rerun = false;

  const run = async () => {
    useTabsStore.getState().setSaving(key, true);
    try {
      do {
        rerun = false;
        await fn();
      } while (rerun);
    } finally {
      useTabsStore.getState().setSaving(key, false);
      running = null;
    }
  };

  const wrapped: SaveFn = (opts) => {
    if (running) {
      if (!opts?.background) rerun = true;
      return running;
    }
    running = run();
    return running;
  };

  return wrapped;
}
