"use client";

import { useRouter } from "next/navigation";
import { Crown, Inbox as InboxIcon, KeyRound, UserMinus, UserPlus, X } from "lucide-react";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore, type CollabNotification } from "@/lib/store/useCollabStore";
import { buildCollabNoteId } from "@/lib/collab/ids";

const PERMISSION_WORD: Record<string, string> = { viewer: "a viewer", editor: "an editor", owner: "the owner" };

function timeAgo(iso: string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

function describe(n: CollabNotification) {
  const who = <strong className="font-medium">{n.actor?.display_name || "Someone"}</strong>;
  const what = n.resource_type === "folder" ? "folder" : "note";
  const name = <span className="font-medium">“{n.resource_name}”</span>;
  switch (n.type) {
    case "invite":
      return { Icon: UserPlus, text: <>{who} shared the {what} {name} with you as {PERMISSION_WORD[n.permission ?? "viewer"]}.</> };
    case "permission_changed":
      return { Icon: KeyRound, text: <>{who} made you {PERMISSION_WORD[n.permission ?? "viewer"]} of {name}.</> };
    case "ownership_transferred":
      return { Icon: Crown, text: <>{who} transferred ownership of the {what} {name} to you.</> };
    case "removed":
      return { Icon: UserMinus, text: <>{who} removed your access to {name}.</> };
  }
}

/** Collaboration notifications on the home page. */
export function Inbox() {
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const available = useCollabStore((s) => s.available);
  const notifications = useCollabStore((s) => s.notifications);
  const markRead = useCollabStore((s) => s.markRead);
  const markAllRead = useCollabStore((s) => s.markAllRead);
  const dismiss = useCollabStore((s) => s.dismiss);

  if (status !== "signed-in" || available === false) return null;
  const unread = notifications.filter((n) => !n.read).length;

  function open(n: CollabNotification) {
    void markRead(n.id);
    if (!n.resource_id || n.resource_type === "folder") return;
    const base = n.file_type === "canvas" ? "/canvas" : "/note";
    router.push(`${base}/${encodeURIComponent(buildCollabNoteId(n.resource_id))}`);
  }

  return (
    <div className="rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark">
      <div className="flex items-center justify-between px-3 py-2 border-b border-line dark:border-lineDark">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-graphite dark:text-graphiteDark">
          <InboxIcon size={13} />
          Inbox
          {unread > 0 && (
            <span className="ml-1 rounded-full bg-accent dark:bg-accentDark px-1.5 text-[10px] leading-4 text-white dark:text-surfaceDark normal-case tracking-normal">
              {unread}
            </span>
          )}
        </h2>
        {unread > 0 && (
          <button onClick={() => void markAllRead()} className="text-xs text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark">
            Mark all read
          </button>
        )}
      </div>
      {notifications.length === 0 ? (
        <p className="px-3 py-3 text-sm text-graphite dark:text-graphiteDark">You&apos;re all caught up.</p>
      ) : (
        <ul className="max-h-72 overflow-y-auto zn-scroll divide-y divide-line dark:divide-lineDark">
          {notifications.map((n) => {
            const { Icon, text } = describe(n);
            const openable = !!n.resource_id && n.type !== "removed";
            return (
              <li key={n.id} className="group flex items-start gap-2.5 px-3 py-2">
                <Icon size={15} className={`mt-0.5 shrink-0 ${n.read ? "text-graphite dark:text-graphiteDark" : "text-accent dark:text-accentDark"}`} />
                <button
                  type="button"
                  disabled={!openable}
                  onClick={() => open(n)}
                  className="flex-1 min-w-0 text-left text-sm text-ink dark:text-inkDark disabled:cursor-default"
                >
                  <span className={n.read ? "opacity-75" : ""}>{text}</span>
                  <span className="block text-[11px] text-graphite dark:text-graphiteDark mt-0.5">
                    {timeAgo(n.created_at)}
                    {openable && n.resource_type === "folder" && " · find it under Shared in the sidebar"}
                  </span>
                </button>
                {!n.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent dark:bg-accentDark" aria-label="Unread" />}
                <button
                  type="button"
                  onClick={() => void dismiss(n.id)}
                  aria-label="Dismiss"
                  className="opacity-0 group-hover:opacity-100 shrink-0 text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark"
                >
                  <X size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
