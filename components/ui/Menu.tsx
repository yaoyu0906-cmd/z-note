"use client";

import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import { giveFocusBack, keepTabInside, rememberOpener } from "@/lib/focus";
import { useFitOnScreen } from "@/lib/useFitOnScreen";

export interface MenuPosition {
  x: number;
  y: number;
}

/** Where a menu is open, and for what. Right-clicks open it at the mouse,
 *  buttons right under themselves; pressing the button again closes it. */
export function useMenu<T = null>() {
  const [menu, setMenu] = useState<(MenuPosition & { data: T }) | null>(null);
  const opener = useRef<Element | null>(null);
  const lastClosed = useRef<{ opener: Element | null; at: number }>({ opener: null, at: 0 });

  const close = useCallback(() => {
    lastClosed.current = { opener: opener.current, at: Date.now() };
    setMenu(null);
  }, []);
  const openAt = useCallback((e: ReactMouseEvent, data: T) => {
    e.preventDefault();
    opener.current = null;
    setMenu({ x: e.clientX, y: e.clientY, data });
  }, []);
  const openFrom = useCallback((e: ReactMouseEvent, data: T) => {
    const el = e.currentTarget;
    // Pressing the button already closed the menu (a press outside it), so
    // this click means "close", not "open again".
    if (lastClosed.current.opener === el && Date.now() - lastClosed.current.at < 400) return;
    opener.current = el;
    const box = el.getBoundingClientRect();
    setMenu({ x: box.left, y: box.bottom + 2, data });
  }, []);
  return { menu, close, openAt, openFrom };
}

/** Marks a text box inside a menu that handles Escape itself. */
const OWN_ESCAPE = "[data-own-escape]";

export function Menu({
  position,
  onClose,
  children,
  className = "w-52",
}: {
  position: MenuPosition;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const style = useFitOnScreen(ref, position);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const box = ref.current!;
    if (document.activeElement !== box) before.current = document.activeElement as HTMLElement | null;
    rememberOpener(box, before.current);
    box.focus({ preventScroll: true });
    // A press elsewhere decides itself what gets the keyboard next.
    let pressedOutside = false;
    const onDown = (e: MouseEvent) => {
      if (box.contains(e.target as Node)) return;
      pressedOutside = true;
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      // A rename box in the menu closes by itself first.
      if (e.key !== "Escape" || (e.target as HTMLElement).closest?.(OWN_ESCAPE)) return;
      // Only the menu: a window under it stays open.
      e.stopPropagation();
      closeRef.current();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
      if (!pressedOutside) giveFocusBack(before.current);
    };
  }, []);

  function moveFocus(e: ReactKeyboardEvent) {
    keepTabInside(ref.current!, e);
    if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || (e.target as HTMLElement).closest(OWN_ESCAPE)) return;
    e.preventDefault();
    // Not also for what's behind it (arrows move things on a canvas).
    e.stopPropagation();
    const items = [...ref.current!.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? at + 1 : at < 0 ? items.length - 1 : at - 1;
    items[(next + items.length) % items.length]?.focus();
  }

  return (
    <div
      ref={ref}
      style={style}
      role="menu"
      tabIndex={-1}
      onKeyDown={moveFocus}
      className={`fixed z-50 ${className} rounded-md border border-line dark:border-lineDark bg-white dark:bg-surfaceDark shadow-lg py-1.5 outline-none`}
    >
      {children}
    </div>
  );
}

interface MenuItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: LucideIcon;
  onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void;
  /** Red: waiting for a second click before deleting. */
  danger?: boolean;
  /** Red text only: something is wrong, or it deletes right away. */
  warn?: boolean;
  iconClassName?: string;
}

export function MenuItem({ icon: Icon, children, danger = false, warn = false, iconClassName = "", ...props }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left disabled:opacity-40 outline-none ${
        danger
          ? "text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40"
          : `enabled:hover:bg-accentSoft dark:enabled:hover:bg-accentSoftDark focus-visible:bg-accentSoft dark:focus-visible:bg-accentSoftDark ${
              warn ? "text-red-600 dark:text-red-400" : "text-ink dark:text-inkDark"
            }`
      }`}
      {...props}
    >
      {Icon && <Icon size={14} className={`shrink-0 ${iconClassName}`} />}
      {children}
    </button>
  );
}

/** Renaming right in the menu. The old name starts selected, so typing
 *  replaces it. Escape goes back to the menu. `onSubmit` gives back why a
 *  name can't be used, which keeps the box open. */
export function MenuRename({
  name,
  label,
  onSubmit,
  onCancel,
}: {
  name: string;
  label: string;
  onSubmit: (name: string) => string | null | void | Promise<string | null | void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (value.trim() === name) onCancel();
    else setProblem((await onSubmit(value.trim())) || null);
  }

  return (
    <div className="px-3 py-1" data-own-escape>
      <div className="flex items-center gap-1">
        <input
          autoFocus
          aria-label={label}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setProblem(null);
          }}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              const menu = e.currentTarget.closest<HTMLElement>('[role="menu"]');
              onCancel();
              menu?.focus({ preventScroll: true });
            }
          }}
          className="min-w-0 flex-1 border-b border-accent bg-transparent text-sm text-ink outline-none dark:border-accentDark dark:text-inkDark"
        />
        <button type="button" onClick={() => void submit()} aria-label="Rename" data-tip="Rename" className="shrink-0 text-accent dark:text-accentDark">
          <Check size={14} />
        </button>
      </div>
      {problem && <p className="pt-1 text-xs text-red-600 dark:text-red-400">{problem}</p>}
    </div>
  );
}

export function MenuSeparator() {
  return <div className="my-1 border-t border-line dark:border-lineDark" />;
}

export function MenuNote({ children }: { children: ReactNode }) {
  return <p className="px-3 py-1 text-xs text-graphite dark:text-graphiteDark">{children}</p>;
}
