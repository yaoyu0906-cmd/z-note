"use client";

import { BoxSelect, Copy, CopyPlus, ClipboardPaste, Trash2, BringToFront, SendToBack, ChevronUp, ChevronDown } from "lucide-react";
import { Menu, MenuItem, MenuSeparator } from "@/components/ui";

interface CanvasContextMenuProps {
  position: { x: number; y: number };
  hasSelection: boolean;
  canPaste: boolean;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReorder: (direction: "front" | "back" | "forward" | "backward") => void;
  onSelectAll: () => void;
  onCopy: () => void;
  onPaste: () => void;
}

export function CanvasContextMenu({
  position,
  hasSelection,
  canPaste,
  onClose,
  onDuplicate,
  onDelete,
  onReorder,
  onSelectAll,
  onCopy,
  onPaste,
}: CanvasContextMenuProps) {
  const then = (act: () => void) => () => {
    act();
    onClose();
  };

  return (
    <Menu position={position} onClose={onClose} className="w-48">
      {hasSelection ? (
        <>
          <MenuItem icon={Copy} onClick={then(onCopy)}>Copy</MenuItem>
          <MenuItem icon={CopyPlus} onClick={then(onDuplicate)}>Duplicate</MenuItem>
          <MenuSeparator />
          <MenuItem icon={BringToFront} onClick={then(() => onReorder("front"))}>Bring to front</MenuItem>
          <MenuItem icon={ChevronUp} onClick={then(() => onReorder("forward"))}>Bring forward</MenuItem>
          <MenuItem icon={ChevronDown} onClick={then(() => onReorder("backward"))}>Send backward</MenuItem>
          <MenuItem icon={SendToBack} onClick={then(() => onReorder("back"))}>Send to back</MenuItem>
          <MenuSeparator />
          <MenuItem icon={Trash2} warn onClick={then(onDelete)}>Delete</MenuItem>
        </>
      ) : (
        <>
          <MenuItem icon={BoxSelect} onClick={then(onSelectAll)}>Select all</MenuItem>
          <MenuItem icon={ClipboardPaste} onClick={then(onPaste)} disabled={!canPaste}>Paste</MenuItem>
        </>
      )}
    </Menu>
  );
}
