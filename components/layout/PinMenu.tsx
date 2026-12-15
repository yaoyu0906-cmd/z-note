"use client";

import { useEffect, useRef } from "react";
import { Star } from "lucide-react";
import { useFitOnScreen } from "@/lib/useFitOnScreen";
import { useCloudPinsStore, type PinnedItem } from "@/lib/store/useCloudPinsStore";

/** Right-click menu for a cloud or shared note that isn't a file in an
 *  open folder (Favorites, Recent, Shared › With me): add it to or
 *  remove it from Favorites. */
export function PinMenu({ item, position, onClose }: { item: PinnedItem; position: { x: number; y: number }; onClose: () => void }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const fitStyle = useFitOnScreen(menuRef, position);
  const isFavorite = useCloudPinsStore((s) => s.favorites.some((f) => f.id === item.id));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Clicks inside the menu must not close it: React handles events on
    // the document itself here, so stopping them in the menu wouldn't keep
    // this listener from running first.
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <div
      ref={menuRef}
      style={fitStyle}
      className="fixed z-50 w-52 rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5"
    >
      <button
        onClick={() => {
          useCloudPinsStore.getState().toggleFavorite(item);
          onClose();
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left text-ink dark:text-inkDark hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      >
        <Star size={14} className="text-graphite dark:text-graphiteDark" />
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </button>
    </div>
  );
}
