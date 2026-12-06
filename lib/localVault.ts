/**
 * Local-first storage for the encrypted API key vault. Mirrors the shape
 * of lib/fs/handleStore.ts (one small IndexedDB store, plain get/set/list)
 * so this reads like the rest of the persistence layer instead of
 * introducing a new pattern.
 *
 * This is the *default* storage backend for BYOK keys: it works with zero
 * account and zero Supabase project configured, matching Z-Note's
 * local-only baseline (see lib/store/useAuthStore.ts). The encryption
 * itself (PBKDF2 + AES-GCM, vault passphrase never leaves the browser) is
 * unchanged from lib/crypto.ts — only *where the ciphertext lives*
 * differs from the original Supabase-only design. Optional cross-device
 * sync layers the existing Supabase `vaults`/`api_keys` tables on top of
 * this (see lib/apiKeys.ts) — local storage remains the source of truth
 * on this device either way.
 */

import type { EncryptedPayload } from "@/lib/crypto";

const DB_NAME = "z-note-vault";
const STORE_NAME = "vault";
const DB_VERSION = 1;
const SALT_KEY = "salt";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_NAME);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  const result = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

function keyForProvider(provider: string): string {
  return `key:${provider}`;
}

export async function getLocalSalt(): Promise<string | null> {
  return idbGet<string>(SALT_KEY);
}

export async function setLocalSalt(salt: string): Promise<void> {
  await idbSet(SALT_KEY, salt);
}

export async function getLocalEncryptedKey(provider: string): Promise<EncryptedPayload | null> {
  return idbGet<EncryptedPayload>(keyForProvider(provider));
}

export async function setLocalEncryptedKey(provider: string, payload: EncryptedPayload): Promise<void> {
  await idbSet(keyForProvider(provider), payload);
}

export async function deleteLocalEncryptedKey(provider: string): Promise<void> {
  await idbDelete(keyForProvider(provider));
}

export async function getAllLocalEncryptedKeys(
  providers: readonly string[]
): Promise<Record<string, EncryptedPayload>> {
  const result: Record<string, EncryptedPayload> = {};
  await Promise.all(
    providers.map(async (provider) => {
      const payload = await getLocalEncryptedKey(provider);
      if (payload) result[provider] = payload;
    })
  );
  return result;
}

/** Wipes the salt and every stored provider key on this device. There's
 *  no way to change a vault passphrase in place — the salt is baked into
 *  every ciphertext via PBKDF2, so a new passphrase needs a fresh salt,
 *  which makes all existing ciphertext undecryptable anyway. This is the
 *  "forgot my passphrase" / "start over" escape hatch (see
 *  resetVault() in lib/apiKeys.ts, which also clears any synced copy). */
export async function resetLocalVault(providers: readonly string[]): Promise<void> {
  await idbDelete(SALT_KEY);
  await Promise.all(providers.map((provider) => deleteLocalEncryptedKey(provider)));
}
