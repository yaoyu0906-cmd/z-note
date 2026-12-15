"use client";

import { ExportPdfButton } from "@/components/editor/ExportPdfButton";
import { Undo2, Redo2, Grid3x3, ZoomIn, ZoomOut, Maximize, Pencil, Eye, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { EditableFilename } from "@/components/editor/EditableFilename";
import { IconButton } from "@/components/ui";
import type { Note } from "@/lib/types/note";

type CanvasMode = "edit" | "view";

interface CanvasTopBarProps {
  note: Note;
  onRename: (updates: { title?: string; path?: string }) => Promise<string | null | void> | void;
  mode: CanvasMode;
  onModeChange: (mode: CanvasMode) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  gridEnabled: boolean;
  onToggleGrid: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  cloudSaveError?: string | null;
  aiPanelOpen: boolean;
  onToggleAIPanel: () => void;
  onExportPdf: () => Promise<void> | void;
  /** View-only access: the Edit mode button is hidden. */
  readOnly?: boolean;
  /** Presence + Share, shown on the modes layer next to Edit / View. */
  collabSlot?: ReactNode;
}

export function CanvasTopBar({
  note,
  onRename,
  mode,
  onModeChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  gridEnabled,
  onToggleGrid,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  cloudSaveError,
  aiPanelOpen,
  onToggleAIPanel,
  onExportPdf,
  readOnly = false,
  collabSlot,
}: CanvasTopBarProps) {
  return (
    <div className="flex items-center justify-between border-b border-line dark:border-lineDark bg-white dark:bg-surfaceDark px-3 py-2 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <EditableFilename title={note.title} path={note.path} type={note.type} onRename={onRename} />
        {cloudSaveError && (
          <span className="text-xs text-red-600 dark:text-red-400 truncate" title={cloudSaveError}>
            Cloud save failed: {cloudSaveError}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {!readOnly && (
          <IconButton label="Edit mode" active={mode === "edit"} onClick={() => onModeChange("edit")}>
            <Pencil size={15} />
          </IconButton>
        )}
        <IconButton label="View mode" active={mode === "view"} onClick={() => onModeChange("view")}>
          <Eye size={15} />
        </IconButton>
        {collabSlot}

        <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />

        <IconButton label="Undo" onClick={onUndo}>
          <Undo2 size={15} className={canUndo ? "" : "opacity-35"} />
        </IconButton>
        <IconButton label="Redo" onClick={onRedo}>
          <Redo2 size={15} className={canRedo ? "" : "opacity-35"} />
        </IconButton>

        <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />

        <IconButton label="Toggle grid" onClick={onToggleGrid}>
          <Grid3x3 size={15} className={gridEnabled ? "text-accent dark:text-accentDark" : ""} />
        </IconButton>

        <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />

        <IconButton label="Zoom out" onClick={onZoomOut}>
          <ZoomOut size={15} />
        </IconButton>
        <button
          onClick={onResetZoom}
          title="Reset view"
          className="text-xs tabular-nums text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark w-11 text-center"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconButton label="Zoom in" onClick={onZoomIn}>
          <ZoomIn size={15} />
        </IconButton>
        <IconButton label="Reset view" onClick={onResetZoom}>
          <Maximize size={14} />
        </IconButton>

        <ExportPdfButton run={onExportPdf} />

        <div className="w-px h-5 bg-line dark:bg-lineDark mx-1" />

        <IconButton label="Canvas AI" active={aiPanelOpen} onClick={onToggleAIPanel}>
          <Sparkles size={15} />
        </IconButton>
      </div>
    </div>
  );
}
