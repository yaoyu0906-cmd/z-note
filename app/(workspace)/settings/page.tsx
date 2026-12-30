"use client";

import { useState } from "react";
import { Folder, Keyboard, Palette, Shapes, Sparkles, User } from "lucide-react";
import { AI_MAINTENANCE_MODE } from "@/lib/ai/maintenance";
import { AppearanceSettings } from "@/components/settings/AppearanceSettings";
import { AISettings } from "@/components/settings/AISettings";
import { ShortcutSettings } from "@/components/settings/ShortcutSettings";
import { CanvasSettings } from "@/components/settings/CanvasSettings";
import { WorkspaceSettings } from "@/components/settings/WorkspaceSettings";
import { AccountSettings } from "@/components/settings/AccountSettings";

const SECTIONS = [
  { id: "account", label: "Account", icon: User },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "ai", label: "AI", icon: Sparkles },
  { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard },
  { id: "canvas", label: "Canvas", icon: Shapes },
  { id: "workspace", label: "Files and folders", icon: Folder },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export default function SettingsPage() {
  const [section, setSection] = useState<SectionId>("account");

  return (
    <div className="flex h-full">
      <nav className="w-52 shrink-0 border-r border-line dark:border-lineDark p-4 space-y-1">
        {SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            onClick={() => setSection(id)}
            className={`flex h-8 w-full items-center gap-2 rounded px-2 text-left text-sm transition-colors ${
              section === id
                ? "bg-accentSoft dark:bg-accentSoftDark text-accent dark:text-accentDark"
                : "text-graphite dark:text-graphiteDark hover:bg-accentSoft hover:text-ink dark:hover:bg-accentSoftDark dark:hover:text-inkDark"
            }`}
          >
            <Icon size={15} className="shrink-0" />
            {label}
          </button>
        ))}
      </nav>

      <div className="flex-1 p-6 max-w-2xl">
        {section === "account" && <AccountSettings />}
        {section === "appearance" && <AppearanceSettings />}
        {section === "ai" &&
          (AI_MAINTENANCE_MODE ? <p className="text-sm text-ink dark:text-inkDark">AI is under maintenance.</p> : <AISettings />)}
        {section === "shortcuts" && <ShortcutSettings />}
        {section === "canvas" && <CanvasSettings />}
        {section === "workspace" && <WorkspaceSettings />}
      </div>
    </div>
  );
}
