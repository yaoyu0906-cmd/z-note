"use client";

import { useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { ChevronRight, FolderPlus, type LucideIcon } from "lucide-react";
import { fileNameProblem } from "@/lib/fileName";

/** Rows step in by this much per level (the first starts at 4). */
export const indent = (depth: number) => 4 + depth * 14;

interface TreeRowProps extends Omit<HTMLAttributes<HTMLDivElement>, "onClick"> {
  depth: number;
  label: string;
  icon?: LucideIcon;
  /** Folders and sections: whether it's open. Leave out for files. */
  open?: boolean;
  onPress: (e: MouseEvent<HTMLButtonElement>) => void;
  /** The file on screen. */
  active?: boolean;
  /** New files go here. */
  target?: boolean;
  /** root: a workspace's name. section: Favorites, Tags… */
  kind?: "item" | "root" | "section";
  dropping?: boolean;
  /** Its menu is open. */
  held?: boolean;
  badge?: ReactNode;
  actions?: ReactNode;
  tip?: string;
}

/** Every line of the sidebar's lists, so they all line up. */
export function TreeRow({
  depth,
  label,
  icon: Icon,
  open,
  onPress,
  active = false,
  target = false,
  kind = "item",
  dropping = false,
  held = false,
  badge,
  actions,
  tip,
  ...rest
}: TreeRowProps) {
  const green = active || target;
  const tone = green ? "text-accent dark:text-accentDark" : "text-graphite dark:text-graphiteDark";
  const text =
    kind === "section"
      ? "text-[13px] font-medium text-graphite dark:text-graphiteDark"
      : `${kind === "root" ? "font-semibold" : ""} ${green ? "text-accent dark:text-accentDark" : "text-ink dark:text-inkDark"}`;
  return (
    <div
      data-held={held}
      className={`zn-row flex h-7 items-center rounded-[5px] pr-1 text-sm transition-colors duration-100 ${
        active || held || dropping ? "bg-accentSoft dark:bg-accentSoftDark" : "hover:bg-accentSoft dark:hover:bg-accentSoftDark"
      } ${dropping ? "ring-1 ring-inset ring-accent dark:ring-accentDark" : ""}`}
      {...rest}
    >
      <button
        type="button"
        onClick={onPress}
        aria-expanded={open}
        aria-current={active ? "page" : undefined}
        data-tip={tip}
        style={{ paddingLeft: indent(depth) }}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[5px] text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent dark:focus-visible:ring-accentDark"
      >
        <span className="flex w-3.5 shrink-0 justify-center text-graphite dark:text-graphiteDark">
          {open !== undefined && (
            <ChevronRight size={13} className={`transition-transform duration-150 ease-out ${open ? "rotate-90" : ""}`} />
          )}
        </span>
        {Icon && <Icon size={15} className={`shrink-0 ${tone}`} />}
        <span className={`min-w-0 truncate ${text}`} data-tip-cut={tip ? undefined : label}>
          {label}
        </span>
      </button>
      {badge && <span className="flex shrink-0 items-center gap-1 pl-1.5 pr-1">{badge}</span>}
      {actions && <span className="zn-row-actions shrink-0">{actions}</span>}
    </div>
  );
}

export function RowAction({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: (e: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      onClick={onClick}
      className="flex h-[22px] w-[22px] items-center justify-center rounded text-graphite outline-none hover:bg-white hover:text-ink focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent dark:focus-visible:ring-accentDark dark:text-graphiteDark dark:hover:bg-surfaceDark dark:hover:text-inkDark"
    >
      <Icon size={14} />
    </button>
  );
}

/** A quiet line of text inside a list, lined up with the names. */
export function TreeHint({ depth, children }: { depth: number; children: ReactNode }) {
  return (
    <p style={{ paddingLeft: indent(depth) + 20 }} className="py-1 pr-2 text-xs leading-relaxed text-graphite dark:text-graphiteDark">
      {children}
    </p>
  );
}

/** Naming a new folder right where it will be. A name that can't be used
 *  keeps the box open and says why. */
export function NewFolderRow({ depth, onSubmit, onCancel }: { depth: number; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState("");
  const name = value.trim();
  const problem = name ? fileNameProblem(value) : null;
  // Enter also takes the box away, which counts as leaving it: act once.
  const done = useRef(false);
  function finish() {
    if (done.current || problem) return;
    done.current = true;
    if (name) onSubmit(name);
    else onCancel();
  }
  return (
    <div>
      <div style={{ paddingLeft: indent(depth) + 20 }} className="flex h-7 items-center gap-1.5 pr-1">
        <FolderPlus size={15} className="shrink-0 text-accent dark:text-accentDark" />
        <input
          autoFocus
          aria-label="Folder name"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={finish}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish();
            if (e.key === "Escape") {
              done.current = true;
              onCancel();
            }
          }}
          placeholder="Folder name"
          className="h-6 w-full min-w-0 rounded border border-accent bg-white px-1.5 text-sm text-ink outline-none dark:border-accentDark dark:bg-surfaceDark dark:text-inkDark"
        />
      </div>
      {problem && (
        <p style={{ paddingLeft: indent(depth) + 41 }} className="py-0.5 pr-2 text-xs text-red-600 dark:text-red-400">
          {problem}
        </p>
      )}
    </div>
  );
}
