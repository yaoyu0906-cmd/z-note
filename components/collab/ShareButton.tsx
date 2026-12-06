"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { IconButton } from "@/components/ui";
import { ShareDialog } from "@/components/collab/ShareDialog";
import type { ShareTarget } from "@/lib/collab/shareTarget";

/** The Share icon in each editor's mode bar (next to Edit / View / Split). */
export function ShareButton({ target }: { target: ShareTarget }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label="Share" onClick={() => setOpen(true)}>
        <UserPlus size={15} />
      </IconButton>
      {open && <ShareDialog open={open} onClose={() => setOpen(false)} target={target} />}
    </>
  );
}
