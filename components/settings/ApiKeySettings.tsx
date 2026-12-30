"use client";

import { useEffect, useState } from "react";
import { saveApiKey, deleteApiKey, canSyncKeys, type Provider } from "@/lib/apiKeys";
import { getLocalSalt } from "@/lib/localVault";
import { DEFAULT_MODELS } from "@/lib/ai/providers";
import { friendlyAIError } from "@/lib/ai/errors";
import { useApiKeyStore } from "@/lib/store/useApiKeyStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { Button, Input, Dialog } from "@/components/ui";

interface ApiKeySettingsProps {
  selectedModels: Record<Provider, string>;
  onModelChange: (provider: Provider, model: string) => void;
}

const PROVIDERS: Provider[] = ["openai", "anthropic", "gemini"];

export function ApiKeySettings({ selectedModels, onModelChange }: ApiKeySettingsProps) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [hasVault, setHasVault] = useState<boolean | null>(null); // null = still checking
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [keyInputs, setKeyInputs] = useState<Partial<Record<Provider, string>>>({});
  const [status, setStatus] = useState<string>("");
  const [savingProvider, setSavingProvider] = useState<Provider | null>(null);

  const unlocked = useApiKeyStore((s) => s.unlocked);
  const loading = useApiKeyStore((s) => s.loading);
  const keys = useApiKeyStore((s) => s.keys);
  const storeError = useApiKeyStore((s) => s.error);
  const unlock = useApiKeyStore((s) => s.unlock);
  const lock = useApiKeyStore((s) => s.lock);
  const refresh = useApiKeyStore((s) => s.refresh);
  const resetVaultAction = useApiKeyStore((s) => s.reset);

  const authStatus = useAuthStore((s) => s.status);
  const syncEnabled = useSettingsStore((s) => s.aiKeySyncEnabled);
  const setSyncEnabled = useSettingsStore((s) => s.setAIKeySyncEnabled);

  // Whether this device already has a vault (a salt was generated on a
  // previous "create") decides whether we show "Create a vault" (new
  // passphrase + confirm) or "Unlock vault" (one field) — asking someone
  // to "unlock" something that doesn't exist yet, or "create" over an
  // existing vault, is exactly the confusing state that made this flow
  // feel broken.
  useEffect(() => {
    if (unlocked) return;
    getLocalSalt().then((salt) => setHasVault(Boolean(salt)));
  }, [unlocked]);

  async function handleUnlock() {
    setFormError(null);
    if (!passphrase) return;
    if (hasVault === false && passphrase !== confirmPassphrase) {
      setFormError("Passphrases don't match.");
      return;
    }
    const ok = await unlock(passphrase);
    if (ok) {
      setPassphrase("");
      setConfirmPassphrase("");
      setStatus(hasVault ? "Vault unlocked for this session." : "Vault created and unlocked for this session.");
    }
    // On failure, the store's own `error` is shown below — leave what the
    // user typed in place so they can just fix it instead of retyping.
  }

  async function handleSaveKey(provider: Provider) {
    const value = keyInputs[provider];
    if (!value) return;
    setSavingProvider(provider);
    try {
      await saveApiKey(provider, value);
      await refresh();
      setKeyInputs((prev) => ({ ...prev, [provider]: "" }));
      setStatus(`${labelFor(provider)} key saved (encrypted, stored on this device).`);
    } catch (err) {
      setStatus(friendlyAIError(err, provider));
    } finally {
      setSavingProvider(null);
    }
  }

  async function handleDeleteKey(provider: Provider) {
    try {
      await deleteApiKey(provider);
      await refresh();
      setStatus(`${labelFor(provider)} key removed.`);
    } catch (err) {
      setStatus(friendlyAIError(err, provider));
    }
  }

  async function handleConfirmReset() {
    await resetVaultAction();
    setResetDialogOpen(false);
    setPassphrase("");
    setConfirmPassphrase("");
    setStatus("");
    setHasVault(false);
  }

  const resetDialog = (
    <Dialog label="Reset vault passphrase?" open={resetDialogOpen} onClose={() => setResetDialogOpen(false)}>
      <div className="p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-ink dark:text-inkDark">Reset vault passphrase?</h2>
          <p className="text-xs text-graphite dark:text-graphiteDark mt-1">
            This permanently deletes every API key stored on this device (and its synced copy, if
            sync is on) — there's no way to recover them. You'll set a new passphrase and re-enter
            your provider keys afterward.
          </p>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={() => setResetDialogOpen(false)} disabled={loading}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={handleConfirmReset} disabled={loading}>
            {loading ? "Resetting…" : "Reset vault"}
          </Button>
        </div>
      </div>
    </Dialog>
  );

  if (!unlocked) {
    return (
      <div className="max-w-sm space-y-3 p-4 border border-line dark:border-lineDark rounded-md bg-white dark:bg-surfaceDark">
        {hasVault === null ? (
          <p className="text-sm text-graphite dark:text-graphiteDark">Checking for an existing vault…</p>
        ) : (
          <>
            <p className="text-sm text-graphite dark:text-graphiteDark">
              {hasVault
                ? "Enter your vault passphrase to unlock your stored keys for this session. It's separate from your login password and never leaves this browser tab."
                : "Set a vault passphrase to encrypt your API keys on this device. It's separate from your login password, never leaves this browser tab, and there's no way to recover it if you forget it — write it down somewhere safe."}
            </p>
            <Input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              // `e.key` can come back empty/undefined for some real keydown
              // events fired from password-manager/autofill interactions in
              // a type="password" field — fall back to the physical key
              // code so Enter still submits instead of silently doing
              // nothing.
              onKeyDown={(e) => (e.key === "Enter" || e.code === "Enter") && handleUnlock()}
              placeholder="Vault passphrase"
              autoFocus
            />
            {hasVault === false && (
              <Input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                onKeyDown={(e) => (e.key === "Enter" || e.code === "Enter") && handleUnlock()}
                placeholder="Confirm passphrase"
              />
            )}
            <Button variant="primary" onClick={handleUnlock} disabled={loading || !passphrase}>
              {loading ? (hasVault ? "Unlocking…" : "Creating…") : hasVault ? "Unlock vault" : "Create vault"}
            </Button>
            {(formError || storeError) && (
              <p className="text-xs text-red-600 dark:text-red-400">{formError || storeError}</p>
            )}
            {status && !formError && !storeError && (
              <p className="text-xs text-graphite dark:text-graphiteDark">{status}</p>
            )}
            {hasVault && (
              <button
                onClick={() => setResetDialogOpen(true)}
                className="text-xs text-graphite dark:text-graphiteDark hover:text-ink dark:hover:text-inkDark underline"
              >
                Forgot your passphrase? Reset vault
              </button>
            )}
          </>
        )}
        {resetDialog}
      </div>
    );
  }

  return (
    <div className="max-w-md space-y-4">
      <div className="space-y-4 p-4 border border-line dark:border-lineDark rounded-md bg-white dark:bg-surfaceDark">
        {PROVIDERS.map((provider) => (
          <div key={provider} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium capitalize text-ink dark:text-inkDark">
                {labelFor(provider)}
                {keys[provider] && (
                  <span className="ml-2 text-[10px] uppercase tracking-wide text-accent dark:text-accentDark">
                    key set
                  </span>
                )}
              </span>
              <select
                value={selectedModels[provider]}
                onChange={(e) => onModelChange(provider, e.target.value)}
                className="text-xs border border-line dark:border-lineDark rounded px-1.5 py-1 bg-white dark:bg-surfaceDark text-ink dark:text-inkDark"
              >
                {DEFAULT_MODELS[provider].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Input
                type="password"
                value={keyInputs[provider] ?? ""}
                onChange={(e) => setKeyInputs((prev) => ({ ...prev, [provider]: e.target.value }))}
                placeholder={keys[provider] ? "Replace key…" : `${labelFor(provider)} API key`}
                className="flex-1"
              />
              <Button size="sm" onClick={() => handleSaveKey(provider)} disabled={savingProvider === provider}>
                {savingProvider === provider ? "Saving…" : "Save"}
              </Button>
              <Button size="sm" variant="danger" onClick={() => handleDeleteKey(provider)} disabled={!keys[provider]}>
                Remove
              </Button>
            </div>
          </div>
        ))}
        <div className="flex items-center justify-between pt-1 border-t border-line dark:border-lineDark">
          <span className="text-xs text-graphite dark:text-graphiteDark">{status || "\u00A0"}</span>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={lock}>
              Lock vault
            </Button>
            <Button size="sm" variant="ghost" className="text-red-600 dark:text-red-400" onClick={() => setResetDialogOpen(true)}>
              Reset passphrase
            </Button>
          </div>
        </div>
      </div>

      <div className="p-4 border border-line dark:border-lineDark rounded-md bg-white dark:bg-surfaceDark space-y-1.5">
        <label className="flex items-center justify-between text-sm">
          <span className="text-ink dark:text-inkDark">Sync keys across devices</span>
          <input
            type="checkbox"
            checked={syncEnabled}
            onChange={(e) => setSyncEnabled(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
        </label>
        <p className="text-xs text-graphite dark:text-graphiteDark">
          {authStatus === "unavailable"
            ? "Not available — this setup has no Supabase project configured. Keys stay local-only, which is the more private default anyway."
            : authStatus === "signed-in"
              ? canSyncKeys()
                ? "Keys stay encrypted the same way, just mirrored to your account so a second device can unlock with the same passphrase."
                : "Enabled, but not syncing yet."
              : "Log in (account menu) for this to take effect. Until then, keys stay local to this device."}
        </p>
      </div>
      {resetDialog}
    </div>
  );
}

function labelFor(provider: Provider): string {
  return provider === "openai" ? "OpenAI" : provider === "anthropic" ? "Anthropic" : "Gemini";
}
