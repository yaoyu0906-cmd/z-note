import { create } from "zustand";
import { ensureVaultAndUnlock, loadAllApiKeys, resetVault, type Provider } from "@/lib/apiKeys";
import { isVaultUnlocked, lockVault } from "@/lib/crypto";

/**
 * Every AI surface (ghost text, the selection toolbar, the AI panel,
 * Canvas AI) needs a decrypted key for the active provider, but only
 * Settings → AI should ever ask for the vault passphrase. This store is
 * the single place that unlock happens — everything else just reads
 * `keys[provider]`, matching how NoteEditorRouter already threaded a
 * (previously always-null) `apiKey` prop down to MarkdownEditor.
 *
 * Decrypted keys are kept in memory only, for this tab's session — never
 * written to localStorage/IndexedDB in plaintext, mirroring lib/crypto.ts's
 * own "session key never persisted" rule.
 */
interface ApiKeyState {
  unlocked: boolean;
  loading: boolean;
  keys: Partial<Record<Provider, string>>;
  error: string | null;

  unlock: (passphrase: string) => Promise<boolean>;
  lock: () => void;
  /** Re-reads all keys from storage — call after saving/deleting a key in
   *  Settings so every open surface picks up the change immediately. */
  refresh: () => Promise<void>;
  /** "Forgot my passphrase" / "start over" — wipes the local vault (and
   *  its synced copy, if any) and returns to a locked, salt-less state so
   *  the next unlock attempt creates a brand new vault. See
   *  resetVault() in lib/apiKeys.ts for why this has to be destructive. */
  reset: () => Promise<void>;
}

export const useApiKeyStore = create<ApiKeyState>((set) => ({
  unlocked: isVaultUnlocked(),
  loading: false,
  keys: {},
  error: null,

  unlock: async (passphrase) => {
    set({ loading: true, error: null });
    try {
      await ensureVaultAndUnlock(passphrase);
      const keys = await loadAllApiKeys();
      set({ unlocked: true, keys, loading: false });
      return true;
    } catch (err) {
      set({ loading: false, error: (err as Error).message || "Could not unlock vault." });
      return false;
    }
  },

  lock: () => {
    lockVault();
    set({ unlocked: false, keys: {} });
  },

  refresh: async () => {
    if (!isVaultUnlocked()) return;
    const keys = await loadAllApiKeys();
    set({ keys });
  },

  reset: async () => {
    set({ loading: true, error: null });
    try {
      await resetVault();
      set({ unlocked: false, keys: {}, loading: false, error: null });
    } catch (err) {
      set({ loading: false, error: (err as Error).message || "Could not reset the vault." });
    }
  },
}));
