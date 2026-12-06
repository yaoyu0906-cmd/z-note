import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Catppuccin Mocha accents (the same palette the editor's color picker
 *  uses) — bright enough to read as a cursor on both themes. */
export const COLLAB_COLORS = [
  "#f38ba8", "#fab387", "#f9e2af", "#a6e3a1", "#94e2d5", "#89dceb",
  "#74c7ec", "#89b4fa", "#b4befe", "#cba6f7", "#f5c2e7", "#eba0ac",
] as const;

export function defaultColorFor(userId: string): string {
  let h = 0;
  for (let i = 0; i < userId.length; i++) h = (h * 31 + userId.charCodeAt(i)) | 0;
  return COLLAB_COLORS[Math.abs(h) % COLLAB_COLORS.length];
}

/** `#rrggbb` + alpha, for selection highlights. */
export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0");
  return `${hex}${a}`;
}

/**
 * Collaborator colour preferences, kept on this device only:
 *  - `myColor` is your own default colour. It's also saved to your profile
 *    (collab_set_color) so other people see it by default.
 *  - `overrides` recolour other people on YOUR screen only.
 */
interface CollabPrefsState {
  myColor: string | null;
  overrides: Record<string, string>;
  setMyColor: (color: string | null) => void;
  setOverride: (userId: string, color: string | null) => void;
}

export const useCollabPrefs = create<CollabPrefsState>()(
  persist(
    (set) => ({
      myColor: null,
      overrides: {},
      setMyColor: (myColor) => set({ myColor }),
      setOverride: (userId, color) =>
        set((s) => {
          const overrides = { ...s.overrides };
          if (color) overrides[userId] = color;
          else delete overrides[userId];
          return { overrides };
        }),
    }),
    { name: "znote-collab-colors" }
  )
);

/** The colour to draw `userId` in, on this device. */
export function resolveColor(
  userId: string,
  profileColor: string | null | undefined,
  prefs: Pick<CollabPrefsState, "myColor" | "overrides">,
  selfId: string | null | undefined
): string {
  if (userId === selfId) return prefs.myColor ?? profileColor ?? defaultColorFor(userId);
  return prefs.overrides[userId] ?? profileColor ?? defaultColorFor(userId);
}

export function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return ((parts[0][0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
