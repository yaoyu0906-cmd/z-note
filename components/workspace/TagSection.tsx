"use client";

import { useState } from "react";
import { Palette, Pencil, Tag as TagIcon, Trash2 } from "lucide-react";
import { ColorPicker } from "@/components/editor/ColorPicker";
import { Fold, Menu, MenuItem, MenuNote, MenuRename, useMenu } from "@/components/ui";
import { TreeRow } from "@/components/workspace/TreeRow";
import { useWorkspaceStore } from "@/lib/store/useWorkspaceStore";
import { useRememberedOpen } from "@/lib/useRememberedOpen";

/** The tags in the open folders. Pressing one shows the files that have it;
 *  a right-click renames, recolors or deletes it. */
export function TagSection() {
  const tags = useWorkspaceStore((s) => s.tags);
  const activeTagFilter = useWorkspaceStore((s) => s.activeTagFilter);
  const { setActiveTagFilter, recolorTag } = useWorkspaceStore.getState();
  const [open, toggle] = useRememberedOpen("tags");
  const { menu, close, openAt } = useMenu<string>();
  const [coloring, setColoring] = useState<string | null>(null);
  const colorTag = tags.find((t) => t.id === coloring);

  if (tags.length === 0) return null;
  return (
    <div className="mt-2">
      <TreeRow depth={0} kind="section" icon={TagIcon} label="Tags" open={open} onPress={toggle} />
      <Fold open={open}>
        <div className="flex flex-wrap gap-1.5 px-2 py-1">
          {tags.map((tag) => {
            const active = activeTagFilter === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveTagFilter(active ? null : tag.id)}
                onContextMenu={(e) => openAt(e, tag.id)}
                className={`flex max-w-full items-center gap-1.5 rounded-full border py-0.5 pl-2 pr-2.5 text-xs transition-colors ${
                  active
                    ? "border-accent bg-accentSoft text-accent dark:border-accentDark dark:bg-accentSoftDark dark:text-accentDark"
                    : "border-line text-ink hover:border-accent dark:border-lineDark dark:text-inkDark dark:hover:border-accentDark"
                }`}
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                <span className="truncate" data-tip-cut={tag.label}>
                  {tag.label}
                </span>
              </button>
            );
          })}
        </div>
      </Fold>
      {menu && (
        <TagMenu
          tagId={menu.data}
          position={menu}
          onClose={close}
          onRecolor={() => {
            setColoring(menu.data);
            close();
          }}
        />
      )}
      {colorTag && (
        <ColorPicker
          open
          onClose={() => setColoring(null)}
          currentColor={colorTag.color}
          onSelect={(hex) => recolorTag(colorTag.id, hex)}
          onClear={() => recolorTag(colorTag.id, "#89b4fa")}
        />
      )}
    </div>
  );
}

function TagMenu({
  tagId,
  position,
  onClose,
  onRecolor,
}: {
  tagId: string;
  position: { x: number; y: number };
  onClose: () => void;
  onRecolor: () => void;
}) {
  const tag = useWorkspaceStore((s) => s.tags.find((t) => t.id === tagId));
  const used = useWorkspaceStore((s) => s.notes.filter((n) => n.tagIds.includes(tagId)).length);
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (!tag) return null;

  function rename(name: string) {
    if (!name) return "Enter a name.";
    useWorkspaceStore.getState().renameTag(tagId, name);
    onClose();
  }

  return (
    <Menu position={position} onClose={onClose}>
      {renaming ? (
        <MenuRename name={tag.label} label="New tag name" onSubmit={rename} onCancel={() => setRenaming(false)} />
      ) : (
        <MenuItem icon={Pencil} onClick={() => setRenaming(true)}>
          Rename
        </MenuItem>
      )}
      <MenuItem icon={Palette} onClick={onRecolor}>
        Change color…
      </MenuItem>
      <MenuItem
        icon={Trash2}
        danger={confirming}
        onClick={() => {
          if (!confirming) {
            setConfirming(true);
            return;
          }
          useWorkspaceStore.getState().deleteTag(tagId);
          onClose();
        }}
      >
        {confirming ? "Click again to delete" : "Delete tag"}
      </MenuItem>
      {confirming && (
        <MenuNote>
          {used === 0 ? "No files have this tag." : `It comes off ${used === 1 ? "1 file" : `${used} files`}. The files stay.`}
        </MenuNote>
      )}
    </Menu>
  );
}
