"use client";

import { useEffect, useState } from "react";
import { CalendarDays, ListChecks } from "lucide-react";
import { Button } from "@/components/ui";
import { useOpenTemplate } from "@/lib/capture/useOpenTemplate";

const CARD =
  "text-left rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark p-3 hover:border-accent transition-colors";

export function TemplateCards() {
  const { openDailyNote, openTodo, needsFolder, connect } = useOpenTemplate();
  // Today's date only after mount: the server's clock and time zone may
  // differ from this computer's.
  const [today, setToday] = useState("");
  useEffect(() => {
    setToday(new Date().toLocaleDateString(undefined, { dateStyle: "medium" }));
  }, []);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => void openDailyNote()} className={CARD}>
          <p className="flex items-center gap-1.5 text-sm font-medium text-ink dark:text-inkDark">
            <CalendarDays size={14} className="text-accent dark:text-accentDark shrink-0" />
            Daily Note
          </p>
          <p className="text-xs text-graphite dark:text-graphiteDark mt-1 h-4">{today}</p>
        </button>
        <button type="button" onClick={() => void openTodo()} className={CARD}>
          <p className="flex items-center gap-1.5 text-sm font-medium text-ink dark:text-inkDark">
            <ListChecks size={14} className="text-accent dark:text-accentDark shrink-0" />
            To-do
          </p>
          <p className="text-xs text-graphite dark:text-graphiteDark mt-1 h-4">Your list</p>
        </button>
      </div>
      {needsFolder && (
        <div className="flex items-center justify-between gap-3 rounded-md border border-line dark:border-lineDark px-4 py-3">
          <p className="text-sm text-ink dark:text-inkDark">
            Daily Note and To-do are saved in a folder on this computer. Open a folder first.
          </p>
          <Button variant="primary" size="sm" onClick={() => void connect()} className="shrink-0">
            Open a folder
          </Button>
        </div>
      )}
    </div>
  );
}
