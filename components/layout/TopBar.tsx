"use client";

import Link from "next/link";
import { TopBarAI } from "@/components/ai/TopBarAI";
import { AccountMenu } from "@/components/layout/AccountMenu";
import { SidebarToggle } from "@/components/layout/Sidebar";
import { Kbd, Logo } from "@/components/ui";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { useShortcutKeys } from "@/lib/keyboard/useShortcutKeys";
import { useUIStore } from "@/lib/store/useUIStore";

export function TopBar() {
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const searchKeys = useShortcutKeys("command-palette");

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-white px-2.5 dark:border-lineDark dark:bg-surfaceDark">
      {/* Equal room on both sides keeps the search in the middle. */}
      <div className="flex flex-1 items-center gap-1.5">
        <SidebarToggle />
        <Link
          href="/"
          data-tip="Home"
          className="zn-home flex items-center gap-2 rounded-md py-1 pl-1 pr-2 text-sm font-semibold tracking-tight text-ink outline-none transition-colors hover:bg-accentSoft focus-visible:ring-2 focus-visible:ring-accent dark:text-inkDark dark:hover:bg-accentSoftDark dark:focus-visible:ring-accentDark"
        >
          <Logo size={22} />
          Z-Note
        </Link>
      </div>

      <button
        type="button"
        onClick={() => setCommandPaletteOpen(true)}
        className="flex h-8 w-full max-w-md items-center gap-2 rounded-md border border-line pl-3 pr-1.5 text-left text-sm text-graphite transition-colors hover:border-accent dark:border-lineDark dark:text-graphiteDark dark:hover:border-accentDark"
      >
        <span className="min-w-0 flex-1 truncate">Search notes and commands</span>
        {searchKeys && <Kbd>{searchKeys}</Kbd>}
      </button>

      <div className="flex flex-1 items-center justify-end gap-1.5">
        {!AI_MAINTENANCE_MODE && <TopBarAI />}
        <AccountMenu />
      </div>
    </header>
  );
}
