import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  encryptApiKey,
  decryptApiKey,
  generateSalt,
  unlockVault,
  lockVault,
  type EncryptedPayload,
} from "@/lib/crypto";
import {
  getLocalSalt,
  setLocalSalt,
  getLocalEncryptedKey,
  setLocalEncryptedKey,
  deleteLocalEncryptedKey,
  getAllLocalEncryptedKeys,
  resetLocalVault,
} from "@/lib/localVault";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";

export type Provider = "openai" | "anthropic" | "gemini";

export const ALL_PROVIDERS: readonly Provider[] = ["openai", "anthropic", "gemini"];

interface VaultRow {
  user_id: string;
  salt: string;
}

interface ApiKeyRow {
  user_id: string;
  provider: Provider;
  ciphertext: string;
  iv: string;
  updated_at: string;
}

/**
 * The vault lives locally by default (IndexedDB, see lib/localVault.ts) —
 * no account or Supabase project required, matching Z-Note's local-only
 * baseline. "Sync keys across devices" (Settings → AI) is an opt-in on
 * top of that: when enabled *and* the user is signed in with a configured
 * Supabase project, keys are also pushed to/pulled from the existing
 * `vaults`/`api_keys` tables, encrypted the exact same way. Local storage
 * stays the source of truth on this device either way, so AI features
 * keep working offline even with sync on.
 */
function cloudSyncActive(): boolean {
  if (!isSupabaseConfigured()) return false;
  if (!useSettingsStore.getState().aiKeySyncEnabled) return false;
  return Boolean(useAuthStore.getState().user?.id);
}

function currentUserId(): string | null {
  return useAuthStore.getState().user?.id ?? null;
}

/**
 * Ensures a local vault salt exists (creating one on first use), derives
 * the AES-GCM key from the passphrase, and caches it in memory for the
 * session. If cloud sync is active, the *cloud* salt (if one already
 * exists from another device) wins, so the same passphrase keeps
 * decrypting to the same key everywhere — the local salt is then updated
 * to match so this device can unlock offline next time too.
 */
export async function ensureVaultAndUnlock(passphrase: string): Promise<void> {
  let salt = await getLocalSalt();

  if (cloudSyncActive()) {
    const userId = currentUserId()!;
    const supabase = createClient();
    const { data: existing } = await supabase
      .from("vaults")
      .select("salt")
      .eq("user_id", userId)
      .maybeSingle<VaultRow>();

    if (existing?.salt) {
      salt = existing.salt;
    } else {
      salt = salt ?? generateSalt().salt;
      const { error } = await supabase.from("vaults").insert({ user_id: userId, salt });
      if (error) throw new Error("Could not reach the sync server. Your local vault is unaffected.");
    }
  }

  if (!salt) salt = generateSalt().salt;
  await setLocalSalt(salt);
  await unlockVault(passphrase, salt);
}

export async function saveApiKey(provider: Provider, plaintextKey: string): Promise<void> {
  const payload: EncryptedPayload = await encryptApiKey(plaintextKey);
  await setLocalEncryptedKey(provider, payload);

  if (cloudSyncActive()) {
    const supabase = createClient();
    const { error } = await supabase.from("api_keys").upsert(
      {
        user_id: currentUserId(),
        provider,
        ciphertext: payload.ciphertext,
        iv: payload.iv,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,provider" }
    );
    // Local save already succeeded — a sync hiccup shouldn't block the
    // user from using the key they just entered.
    if (error) console.error("API key sync failed", error);
  }
}

export async function loadApiKey(provider: Provider): Promise<string | null> {
  let payload = await getLocalEncryptedKey(provider);

  if (!payload && cloudSyncActive()) {
    const supabase = createClient();
    const { data } = await supabase
      .from("api_keys")
      .select("ciphertext, iv")
      .eq("user_id", currentUserId())
      .eq("provider", provider)
      .maybeSingle<ApiKeyRow>();
    if (data) {
      payload = { ciphertext: data.ciphertext, iv: data.iv };
      await setLocalEncryptedKey(provider, payload); // cache locally for next time / offline use
    }
  }

  if (!payload) return null;
  return decryptApiKey(payload);
}

export async function loadAllApiKeys(): Promise<Partial<Record<Provider, string>>> {
  const local = await getAllLocalEncryptedKeys(ALL_PROVIDERS);
  const missing = ALL_PROVIDERS.filter((p) => !local[p]);

  if (missing.length > 0 && cloudSyncActive()) {
    const supabase = createClient();
    const { data } = await supabase
      .from("api_keys")
      .select("provider, ciphertext, iv")
      .eq("user_id", currentUserId());
    for (const row of data ?? []) {
      const payload = { ciphertext: row.ciphertext, iv: row.iv };
      local[row.provider as Provider] = payload;
      await setLocalEncryptedKey(row.provider as Provider, payload);
    }
  }

  const result: Partial<Record<Provider, string>> = {};
  for (const provider of ALL_PROVIDERS) {
    const payload = local[provider];
    if (payload) {
      try {
        result[provider] = await decryptApiKey(payload);
      } catch {
        // AES-GCM's integrity check fails (an OperationError, not a very
        // readable one) whenever the derived key doesn't match what a
        // key was actually encrypted with — in practice, this means the
        // passphrase just entered isn't the one this vault was created
        // with. Surface that plainly instead of a cryptic browser error.
        throw new Error("Incorrect passphrase for this vault. If you've forgotten it, use \"Reset vault passphrase\" to start over.");
      }
    }
  }
  return result;
}

export async function deleteApiKey(provider: Provider): Promise<void> {
  await deleteLocalEncryptedKey(provider);
  if (cloudSyncActive()) {
    const supabase = createClient();
    const { error } = await supabase
      .from("api_keys")
      .delete()
      .eq("user_id", currentUserId())
      .eq("provider", provider);
    if (error) console.error("API key sync delete failed", error);
  }
}

/** Whether "sync across devices" is actually usable right now (signed in
 *  + a Supabase project is configured) — the Settings toggle itself can
 *  be flipped even when this is false, it just won't take effect until
 *  both conditions are met. */
export function canSyncKeys(): boolean {
  return isSupabaseConfigured() && Boolean(currentUserId());
}

/**
 * "Reset vault passphrase" — deletes the local salt and every locally
 * stored key, and locks the session so a new passphrase (and therefore a
 * new salt) can be created from scratch. This is destructive by design:
 * a passphrase can't be changed in place (see resetLocalVault's comment),
 * so the only honest option is to start over, which means every provider
 * key has to be re-entered afterward.
 *
 * If cloud sync is active, the synced copy is wiped too (best effort) —
 * otherwise the next unlock on this device would just pull the *old*
 * salt back down from Supabase and reproduce the exact problem being
 * reset. A sync failure here doesn't block the local reset from
 * completing, since leaving stale, now-undecryptable data behind locally
 * would be worse than a stale row remaining in Supabase.
 */
export async function resetVault(): Promise<void> {
  await resetLocalVault(ALL_PROVIDERS);
  lockVault();

  if (cloudSyncActive()) {
    const userId = currentUserId()!;
    const supabase = createClient();
    const { error: keysError } = await supabase.from("api_keys").delete().eq("user_id", userId);
    if (keysError) console.error("Vault reset: cloud key cleanup failed", keysError);
    const { error: vaultError } = await supabase.from("vaults").delete().eq("user_id", userId);
    if (vaultError) console.error("Vault reset: cloud salt cleanup failed", vaultError);
  }
}
