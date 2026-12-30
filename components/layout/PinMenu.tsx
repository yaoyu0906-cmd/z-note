"use client";

import { Star } from "lucide-react";
import { Menu, MenuItem } from "@/components/ui";
import { useCloudPinsStore, type PinnedItem } from "@/lib/store/useCloudPinsStore";

/** Menu for a cloud or shared note that isn't a file in an open folder
 *  (Favorites, Shared with me): add it to or remove it from Favorites. */
export function PinMenu({ item, position, onClose }: { item: PinnedItem; position: { x: number; y: number }; onClose: () => void }) {
  const isFavorite = useCloudPinsStore((s) => s.favorites.some((f) => f.id === item.id));
  return (
    <Menu position={position} onClose={onClose}>
      <MenuItem
        icon={Star}
        iconClassName={isFavorite ? "fill-current text-accent dark:text-accentDark" : ""}
        onClick={() => {
          useCloudPinsStore.getState().toggleFavorite(item);
          onClose();
        }}
      >
        {isFavorite ? "Remove from Favorites" : "Add to Favorites"}
      </MenuItem>
    </Menu>
  );
}
