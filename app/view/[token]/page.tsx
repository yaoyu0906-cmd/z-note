"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Eye, FileText, Folder, Loader2 } from "lucide-react";
import { ReadOnlyContent } from "@/components/view/ReadOnlyContent";
import { publicLinkApi, PublicLinkError, type PublicFile, type PublicLinkResult } from "@/lib/collab/publicLink";

/** How often an open link page checks for the owner's latest saved version. */
const REFRESH_MS = 30_000;

type Status = { kind: "loading" } | { kind: "missing" } | { kind: "error"; message: string } | { kind: "ready"; data: PublicLinkResult };

function displayName(name: string): string {
  return name.replace(/\.(md|txt|note|canvas)$/i, "");
}

function formatUpdated(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function ViewLinkPage({ params }: { params: { token: string } }) {
  const { token } = params;
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [file, setFile] = useState<PublicFile | null>(null);
  const [fileLoading, setFileLoading] = useState(false);

  const load = useCallback(
    async (quiet: boolean) => {
      if (!quiet) setStatus({ kind: "loading" });
      try {
        const data = await publicLinkApi.open(token);
        setStatus(data ? { kind: "ready", data } : { kind: "missing" });
      } catch (err) {
        if (!quiet) setStatus({ kind: "error", message: err instanceof PublicLinkError ? err.message : "Couldn't open this link." });
      }
    },
    [token]
  );

  useEffect(() => {
    void load(false);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const folder = status.kind === "ready" && status.data.is_folder ? status.data : null;
  const files = useMemo(() => folder?.entries.filter((e) => !e.is_folder) ?? [], [folder]);
  const selectedEntry = files.find((e) => e.id === selectedId) ?? null;

  // A folder link: open the first note by default, and re-fetch the open
  // one whenever the listing says it changed.
  useEffect(() => {
    if (!folder) return;
    if (!selectedId || !files.some((e) => e.id === selectedId)) setSelectedId(files[0]?.id ?? null);
  }, [folder, files, selectedId]);

  const selectedVersion = selectedEntry?.updated_at;
  useEffect(() => {
    if (!selectedId) {
      setFile(null);
      return;
    }
    let cancelled = false;
    setFileLoading(true);
    publicLinkApi
      .file(token, selectedId)
      .then((f) => !cancelled && setFile(f))
      .catch(() => !cancelled && setFile(null))
      .finally(() => !cancelled && setFileLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token, selectedId, selectedVersion]);

  useEffect(() => {
    if (status.kind === "ready") document.title = `${displayName(status.data.name)} · Z-Note`;
  }, [status]);

  if (status.kind !== "ready") {
    return (
      <div className="h-screen flex items-center justify-center bg-paper dark:bg-paperDark px-6">
        <div className="max-w-sm text-center space-y-2">
          {status.kind === "loading" ? (
            <p className="flex items-center justify-center gap-2 text-sm text-graphite dark:text-graphiteDark">
              <Loader2 size={14} className="animate-spin" /> Opening…
            </p>
          ) : (
            <>
              <p className="text-sm font-semibold text-ink dark:text-inkDark">
                {status.kind === "missing" ? "This link doesn't work" : "Couldn't open this link"}
              </p>
              <p className="text-xs text-graphite dark:text-graphiteDark">
                {status.kind === "missing"
                  ? "The owner may have turned it off, or the note was removed. Ask them for a new link."
                  : status.message}
              </p>
            </>
          )}
          <Link href="/" className="inline-block pt-2 text-xs text-accent dark:text-accentDark underline">
            Go to Z-Note
          </Link>
        </div>
      </div>
    );
  }

  const data = status.data;
  const shown = data.is_folder ? file : data;

  return (
    <div className="h-screen flex flex-col bg-paper dark:bg-paperDark">
      <header className="flex items-center gap-3 px-4 h-11 border-b border-line dark:border-lineDark shrink-0">
        <Link href="/" className="text-sm font-semibold text-ink dark:text-inkDark shrink-0">
          Z-Note
        </Link>
        <span className="text-line dark:text-lineDark">/</span>
        <span className="flex items-center gap-1.5 min-w-0 text-sm text-ink dark:text-inkDark">
          {data.is_folder ? <Folder size={14} className="shrink-0 text-graphite dark:text-graphiteDark" /> : null}
          <span className="truncate">{displayName(data.name)}</span>
          {data.is_folder && shown ? (
            <span className="truncate text-graphite dark:text-graphiteDark">/ {displayName(shown.name)}</span>
          ) : null}
        </span>
        <span className="ml-auto flex items-center gap-3 shrink-0 text-[11px] text-graphite dark:text-graphiteDark">
          {data.owner_name && <span className="hidden sm:inline">Shared by {data.owner_name}</span>}
          {shown && <span className="hidden md:inline">Updated {formatUpdated(shown.updated_at)}</span>}
          <span className="flex items-center gap-1 rounded-full bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark px-2 py-0.5">
            <Eye size={12} /> View only
          </span>
        </span>
      </header>

      <div className="flex flex-1 min-h-0">
        {data.is_folder && (
          <nav className="w-56 shrink-0 border-r border-line dark:border-lineDark overflow-y-auto zn-scroll py-2">
            {files.length === 0 ? (
              <p className="px-3 text-xs text-graphite dark:text-graphiteDark">This folder is empty.</p>
            ) : (
              files.map((entry) => (
                <button
                  key={entry.id}
                  onClick={() => setSelectedId(entry.id)}
                  data-tip={entry.path}
                  className={
                    "w-full flex items-center gap-2 px-3 py-1.5 text-left text-sm truncate " +
                    (entry.id === selectedId
                      ? "bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark"
                      : "text-ink dark:text-inkDark hover:bg-line/50 dark:hover:bg-lineDark/50")
                  }
                >
                  <FileText size={13} className="shrink-0 opacity-70" />
                  <span className="truncate">{displayName(entry.path)}</span>
                </button>
              ))
            )}
          </nav>
        )}

        <main className="flex-1 min-w-0 min-h-0">
          {shown ? (
            // Re-mount on a new version so editors pick up the new content.
            <ReadOnlyContent key={`${shown.name}:${shown.updated_at}`} fileType={shown.file_type} content={shown.content} />
          ) : data.is_folder && fileLoading ? (
            <p className="p-4 flex items-center gap-2 text-sm text-graphite dark:text-graphiteDark">
              <Loader2 size={13} className="animate-spin" /> Loading…
            </p>
          ) : null}
        </main>
      </div>
    </div>
  );
}
