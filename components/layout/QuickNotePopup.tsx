"use client";

import { useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { useUIStore } from "@/lib/store/useUIStore";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";

type Problem = "no-workspace" | "write-failed" | null;

export function QuickNotePopup() {
  const open = useUIStore((s) => s.quickNoteOpen);
  const setOpen = useUIStore((s) => s.setQuickNoteOpen);
  const addQuickNote = useWorkspaceStore((s) => s.addQuickNote);
  const connectWorkspace = useWorkspaceStore((s) => s.connectWorkspace);
  const [text, setText] = useState("");
  const [savedFlash, setSavedFlash] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  // A ref, not state: a second Enter in the same tick must see it.
  const savingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function close() {
    setProblem(null);
    setOpen(false);
  }

  async function save() {
    if (savingRef.current) return;
    if (!text.trim()) {
      close();
      return;
    }
    savingRef.current = true;
    let saved = false;
    try {
      const result = await addQuickNote(text.trim());
      if (!result.ok) {
        // Keep the text: nothing was saved.
        setProblem(result.reason);
        return;
      }
      saved = true;
      setProblem(null);
      setSavedFlash(true);
      setTimeout(() => {
        setSavedFlash(false);
        setText("");
        setOpen(false);
        // Only now: an Enter during the "Saved" flash (the text is still
        // in the box) must not save the same note again as "(2)".
        savingRef.current = false;
      }, 500);
    } finally {
      if (!saved) savingRef.current = false;
    }
  }

  async function openFolder() {
    const connected = await connectWorkspace();
    if (connected) await save();
    else textareaRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void save();
    }
  }

  return (
    <Dialog open={open} onClose={close} label="Quick note" placement="top">
      <div className="p-3">
        <textarea
          ref={textareaRef}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          placeholder="Type a thought. Press Enter to save."
          className="w-full resize-none text-sm outline-none bg-transparent text-ink dark:text-inkDark placeholder:text-graphite dark:placeholder:text-graphiteDark"
        />
        <p className="text-[11px] text-graphite dark:text-graphiteDark mt-1">Enter to save · Shift+Enter for a new line</p>
      </div>
      {savedFlash && <div className="px-3 pb-2 text-xs text-accent dark:text-accentDark">Saved to Quick Notes.</div>}
      {problem === "no-workspace" && (
        <div className="px-3 pb-3 flex items-center justify-between gap-3">
          <p className="text-xs text-graphite dark:text-graphiteDark">
            Quick Notes are saved in a folder on this computer. Open a folder first.
          </p>
          <Button size="sm" variant="primary" onClick={() => void openFolder()} className="shrink-0">
            Open a folder
          </Button>
        </div>
      )}
      {problem === "write-failed" && (
        <div className="px-3 pb-3 text-xs text-red-600 dark:text-red-400">
          Couldn&apos;t save to the Quick Notes folder. Make sure Z-Note can still use this folder, then try again.
        </div>
      )}
    </Dialog>
  );
}
