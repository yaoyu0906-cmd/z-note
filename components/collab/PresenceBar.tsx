"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WifiOff, Radio } from "lucide-react";
import type { CollabSession, PeerInfo } from "@/lib/collab/session";
import { useSessionSnapshot } from "@/lib/collab/useCollab";
import { collabApi } from "@/lib/collab/api";
import { resolveColor, useCollabPrefs } from "@/lib/collab/colors";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { Avatar } from "@/components/collab/Avatar";
import { CollabColorPicker } from "@/components/collab/CollabColorPicker";

const PERMISSION_LABEL = { owner: "Owner", editor: "Can edit", viewer: "Can view" } as const;

/** Resolves the colour each person is drawn in on THIS screen. */
export function usePeerColor() {
  const prefs = useCollabPrefs();
  const selfId = useAuthStore((s) => s.user?.id);
  return (userId: string, presenceColor?: string | null) => resolveColor(userId, presenceColor, prefs, selfId);
}

/**
 * Who is here right now: a compact avatar stack in the editor's mode bar.
 * Clicking it opens the list of people in the note, each with their colour
 * — click a dot to recolour that person (on your screen only), or your own
 * dot to change the colour everyone sees you in by default.
 */
export function PresenceBar({ session }: { session: CollabSession | null }) {
  const snapshot = useSessionSnapshot(session);
  const selfId = useAuthStore((s) => s.user?.id);
  const colorFor = usePeerColor();
  const setMyColor = useCollabPrefs((s) => s.setMyColor);
  const setOverride = useCollabPrefs((s) => s.setOverride);
  const overrides = useCollabPrefs((s) => s.overrides);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // One entry per person (the same account in two tabs shows once).
  const people = useMemo(() => {
    const byUser = new Map<string, PeerInfo>();
    for (const p of snapshot?.peers ?? []) if (!byUser.has(p.userId)) byUser.set(p.userId, p);
    return [...byUser.values()].sort((a, b) => (a.userId === selfId ? -1 : b.userId === selfId ? 1 : a.joinedAt - b.joinedAt));
  }, [snapshot?.peers, selfId]);

  if (!session || !snapshot) return null;
  if (snapshot.status === "revoked") return null;

  const others = people.filter((p) => p.userId !== selfId);
  const statusChip =
    snapshot.status === "offline" ? (
      <span className="inline-flex items-center gap-1 text-[11px] text-graphite dark:text-graphiteDark" title="You're offline">
        <WifiOff size={12} /> Offline
      </span>
    ) : snapshot.status === "solo" || snapshot.status === "error" ? (
      <span className="inline-flex items-center gap-1 text-[11px] text-graphite dark:text-graphiteDark" title="Changes still save, but live updates from others are paused">
        <Radio size={12} /> Live updates paused
      </span>
    ) : null;

  async function changeMyColor(color: string) {
    setMyColor(color);
    try {
      await collabApi.setColor(color);
    } catch {
      // Still applied on this device; others see it once it can be saved.
    }
  }

  return (
    <div ref={ref} className="relative flex items-center gap-2">
      {statusChip}
      {people.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title={others.length ? `${others.length + 1} people here` : "Only you are here"}
          className="flex items-center -space-x-1.5 rounded-full px-1 py-0.5 hover:bg-accentSoft dark:hover:bg-accentSoftDark"
        >
          {people.slice(0, 4).map((p) => (
            <Avatar key={p.userId} name={p.name} avatarUrl={p.avatarUrl} color={colorFor(p.userId, p.color)} size={20} />
          ))}
          {people.length > 4 && (
            <span className="ml-2 text-[11px] text-graphite dark:text-graphiteDark">+{people.length - 4}</span>
          )}
        </button>
      )}

      {open && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-64 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5">
          <p className="px-3 pb-1 text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark">In this note</p>
          {people.map((p) => {
            const isSelf = p.userId === selfId;
            const color = colorFor(p.userId, p.color);
            return (
              <div key={p.userId} className="flex items-center gap-2 px-3 py-1.5">
                <CollabColorPicker
                  color={color}
                  label={isSelf ? "Change your colour" : `Change ${p.name}'s colour on your screen`}
                  onChange={(c) => (isSelf ? void changeMyColor(c) : setOverride(p.userId, c))}
                  onReset={!isSelf && overrides[p.userId] ? () => setOverride(p.userId, null) : undefined}
                />
                <Avatar name={p.name} avatarUrl={p.avatarUrl} color={color} size={20} />
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-sm text-ink dark:text-inkDark">
                    {p.name}
                    {isSelf && <span className="text-graphite dark:text-graphiteDark"> (you)</span>}
                  </span>
                  <span className="block text-[11px] text-graphite dark:text-graphiteDark">{PERMISSION_LABEL[p.permission]}</span>
                </span>
              </div>
            );
          })}
          <p className="px-3 pt-1 text-[11px] text-graphite dark:text-graphiteDark">
            Click a dot to change a colour. Your own colour is your default for everyone; other people&apos;s colours only change on your screen.
          </p>
        </div>
      )}
    </div>
  );
}
