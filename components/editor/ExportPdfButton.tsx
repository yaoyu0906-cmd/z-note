"use client";

import { useState } from "react";
import { FileDown } from "lucide-react";
import { IconButton } from "@/components/ui";

/** "Export as PDF" in an editor's header. `run` builds and prints the copy. */
export function ExportPdfButton({ run }: { run: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  return (
    <IconButton
      label="Export as PDF"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await run();
        } catch (err) {
          console.error("PDF export failed.", err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <FileDown size={15} />
    </IconButton>
  );
}
