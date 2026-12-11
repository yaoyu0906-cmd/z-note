"use client";

import { Eye, Lock, WifiOff } from "lucide-react";
import type { SessionSnapshot } from "@/lib/collab/session";

/** One line under the editor's header explaining why it can't be edited. */
export function CollabBanner({ snapshot, isSharedWithMe }: { snapshot: SessionSnapshot | null; isSharedWithMe: boolean }) {
  if (!snapshot) return null;

  let icon = <Eye size={13} className="shrink-0" />;
  let text: string | null = null;
  let tone = "text-graphite dark:text-graphiteDark bg-paper dark:bg-paperDark";

  if (snapshot.status === "revoked") {
    icon = <Lock size={13} className="shrink-0" />;
    text = snapshot.error ?? "This item was deleted, or you no longer have access to it.";
    tone = "text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40";
  } else if (snapshot.permission === "viewer") {
    text = "View only — the owner can give you edit access.";
  } else if (isSharedWithMe && snapshot.status === "offline") {
    icon = <WifiOff size={13} className="shrink-0" />;
    text = "You're offline. Editing this shared note is paused until you reconnect.";
  } else if (isSharedWithMe && snapshot.status === "error") {
    icon = <WifiOff size={13} className="shrink-0" />;
    text = snapshot.error ?? "Couldn't reach the shared copy. Check your connection.";
  }

  if (!text) return null;
  return (
    <div className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border-b border-line dark:border-lineDark ${tone}`}>
      {icon}
      {text}
    </div>
  );
}
