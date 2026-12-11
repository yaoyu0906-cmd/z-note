"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X, Users, Loader2, Link2, Copy, Check } from "lucide-react";
import { Dialog, Button, Input, Select } from "@/components/ui";
import { Avatar } from "@/components/collab/Avatar";
import { CollabColorPicker } from "@/components/collab/CollabColorPicker";
import { usePeerColor } from "@/components/collab/PresenceBar";
import { collabApi, friendlyCollabError, viewLinkUrl, type Collaborator, type Permission } from "@/lib/collab/api";
import { resolveShareTarget, targetKey, targetName, type ResolvedTarget, type ShareTarget } from "@/lib/collab/shareTarget";
import { useCollabPrefs } from "@/lib/collab/colors";
import { useAuthStore } from "@/lib/store/useAuthStore";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useSyncStore } from "@/lib/store/useSyncStore";

const INVITE_OPTIONS = [
  { value: "viewer", label: "Viewer" },
  { value: "editor", label: "Editor" },
  { value: "owner", label: "Owner" },
];

const PERMISSION_OPTIONS = [
  { value: "viewer", label: "Viewer" },
  { value: "editor", label: "Editor" },
  { value: "owner", label: "Make owner" },
];

const PERMISSION_LABEL: Record<Permission, string> = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  target: ShareTarget;
}

type Confirm =
  | { kind: "transfer"; label: string; run: () => Promise<void> }
  | { kind: "stop" }
  | null;

export function ShareDialog({ open, onClose, target }: ShareDialogProps) {
  const authStatus = useAuthStore((s) => s.status);
  const selfId = useAuthStore((s) => s.user?.id ?? null);
  const colorFor = usePeerColor();
  const setOverride = useCollabPrefs((s) => s.setOverride);
  const setMyColor = useCollabPrefs((s) => s.setMyColor);
  const overrides = useCollabPrefs((s) => s.overrides);

  const [resolved, setResolved] = useState<ResolvedTarget | null>(null);
  const [myPermission, setMyPermission] = useState<Permission | null>(null);
  const [people, setPeople] = useState<Collaborator[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [invitePermission, setInvitePermission] = useState<Permission>("editor");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** Set once ownership has been handed over: the dialog then only shows
   *  what happened, so nothing more can be typed or shared from it. */
  const [transferredTo, setTransferredTo] = useState<string | null>(null);

  const name = targetName(target);
  // Parents re-render constantly (an editor re-renders per keystroke), so
  // the target object changes identity; only reload when it really changes.
  const targetRef = useRef(target);
  targetRef.current = target;
  const key = targetKey(target);
  const isOwner = myPermission === "owner";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await resolveShareTarget(targetRef.current, false);
      setResolved(r);
      if (r.error && !r.needsCloudCopy) setError(r.error);
      if (r.resourceId) {
        const state = await collabApi.state(r.resourceId);
        setMyPermission(state.permission);
        setPeople(state.permission ? await collabApi.listCollaborators(r.resourceId) : []);
        setLinkToken(state.permission === "owner" ? await collabApi.getLink(r.resourceId) : null);
      } else {
        // Your own item that isn't in the cloud yet.
        setMyPermission(r.error && !r.needsCloudCopy ? null : "owner");
        setPeople([]);
        setLinkToken(null);
      }
    } catch (err) {
      setError(friendlyCollabError(err));
    } finally {
      setLoading(false);
    }
  }, [key]);

  useEffect(() => {
    if (!open || authStatus !== "signed-in") return;
    setEmail("");
    setNotice(null);
    setConfirm(null);
    setCopied(false);
    setInvitePermission("editor");
    setTransferredTo(null);
    void load();
  }, [open, authStatus, load]);

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (success) setNotice(success);
      await useCollabStore.getState().refresh();
      await load();
    } catch (err) {
      setError(friendlyCollabError(err));
    } finally {
      setBusy(false);
    }
  }

  /** Hands ownership over. Afterwards the previous owner has no access to
   *  the shared item (see supabase/share_links.sql); a local file, if there
   *  is one, stays on this device as an ordinary separate note and stops
   *  mirroring to the cloud row (which now belongs to someone else) —
   *  otherwise the next local save would quietly recreate a cloud copy. */
  async function runTransfer(action: () => Promise<void>, newOwner: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setTransferredTo(newOwner);
      setEmail("");
      setLinkToken(null);
      setMyPermission(null);
      if (resolved?.local) {
        await useSyncStore.getState().unsync(resolved.local.workspaceId, resolved.local.path, resolved.isFolder, { deleteCloud: false });
      } else {
        // Cloud-only item: nudge the Cloud list (it reloads when the
        // synced set changes) so the transferred item disappears from it.
        useSyncStore.setState((s) => ({ syncedEntries: { ...s.syncedEntries } }));
      }
      await useCollabStore.getState().refresh();
    } catch (err) {
      setError(friendlyCollabError(err));
    } finally {
      setBusy(false);
    }
  }

  async function ensureResource(): Promise<string> {
    if (resolved?.resourceId) return resolved.resourceId;
    const r = await resolveShareTarget(targetRef.current, true);
    setResolved(r);
    if (!r.resourceId) throw new Error(r.error ?? "Couldn't share this item.");
    return r.resourceId;
  }

  function handleInvite() {
    const address = email.trim();
    if (!address) return;
    const doInvite = async () => {
      const id = await ensureResource();
      await collabApi.share(id, address, invitePermission);
      setEmail("");
    };
    if (invitePermission === "owner") {
      setConfirm({ kind: "transfer", label: address, run: () => runTransfer(doInvite, address) });
      return;
    }
    void run(doInvite, `Shared with ${address}.`).catch(() => undefined);
  }

  function handleChangePermission(person: Collaborator, permission: Permission) {
    const id = resolved?.resourceId;
    if (!id || permission === person.permission) return;
    const doChange = async () => {
      await collabApi.setPermission(id, person.user_id, permission);
    };
    if (permission === "owner") {
      setConfirm({ kind: "transfer", label: person.display_name, run: () => runTransfer(doChange, person.display_name) });
      return;
    }
    void run(doChange);
  }

  function handleCreateLink() {
    void run(async () => {
      const id = await ensureResource();
      setLinkToken(await collabApi.createLink(id));
    }).catch(() => undefined);
  }

  function handleRevokeLink() {
    const id = resolved?.resourceId;
    if (id) void run(() => collabApi.revokeLink(id), "Link turned off. It no longer opens.");
  }

  async function handleCopyLink() {
    if (!linkToken) return;
    try {
      await navigator.clipboard.writeText(viewLinkUrl(linkToken));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy. Select the link and copy it manually.");
    }
  }

  const direct = people.filter((p) => p.permission !== "owner" && !p.inherited);
  const kind = resolved?.isFolder ? "folder" : "note";
  const selfShare = people.find((p) => p.user_id === selfId && !p.inherited && p.permission !== "owner");

  return (
    // Anchored at the top: its height changes as people are added or the
    // link is turned on/off, and a centered dialog jumped each time.
    <Dialog open={open} onClose={onClose} placement="top">
      <div className="p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink dark:text-inkDark">
              <Users size={15} className="text-accent dark:text-accentDark shrink-0" />
              <span className="truncate">Share “{name}”</span>
            </h2>
            <p className="text-xs text-graphite dark:text-graphiteDark mt-0.5">
              People you add open it with their Z-Note account. A view-only link works without one.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-graphite hover:text-ink dark:text-graphiteDark dark:hover:text-inkDark">
            <X size={15} />
          </button>
        </div>

        {authStatus !== "signed-in" ? (
          <p className="text-sm text-graphite dark:text-graphiteDark">
            {authStatus === "unavailable"
              ? "Sharing needs a cloud account, and this setup has no Supabase project configured."
              : (
                <>
                  <Link href="/login" className="text-accent dark:text-accentDark underline">Sign in</Link> to share notes and folders.
                </>
              )}
          </p>
        ) : transferredTo ? (
          <div className="space-y-3">
            <p className="text-sm text-ink dark:text-inkDark">
              <strong>{transferredTo}</strong> is now the owner of this {kind}. You no longer have access to the shared copy.
            </p>
            <p className="text-xs text-graphite dark:text-graphiteDark">
              {resolved?.local
                ? `Your local ${kind} stays on this device as a separate ${kind}. It's no longer connected to the shared one and no longer syncs to the cloud.`
                : `It has been removed from your cloud files.`}
            </p>
            <div className="flex justify-end">
              <Button size="sm" variant="primary" onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : loading && !resolved ? (
          <p className="flex items-center gap-2 text-sm text-graphite dark:text-graphiteDark">
            <Loader2 size={13} className="animate-spin" /> Loading…
          </p>
        ) : (
          <>
            {isOwner && (
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => (e.key === "Enter" || e.code === "Enter") && handleInvite()}
                    placeholder="Email address"
                    className="flex-1"
                    disabled={busy}
                  />
                  <Select
                    value={invitePermission}
                    options={INVITE_OPTIONS}
                    onChange={(v) => setInvitePermission(v as Permission)}
                    aria-label="Permission"
                  />
                  <Button variant="primary" onClick={handleInvite} disabled={busy || !email.trim()}>
                    {busy ? "…" : "Invite"}
                  </Button>
                </div>
                {resolved?.needsCloudCopy && (
                  <p className="text-[11px] text-graphite dark:text-graphiteDark">
                    Sharing keeps a cloud copy of this {resolved.isFolder ? "folder" : "note"} (it counts toward your cloud storage).
                  </p>
                )}
                {invitePermission === "owner" && (
                  <p className="text-[11px] text-graphite dark:text-graphiteDark">
                    Owner hands this {resolved?.isFolder ? "folder" : "note"} over — they become the owner and you lose access to it.
                  </p>
                )}
              </div>
            )}

            {confirm?.kind === "transfer" && (
              <div className="rounded-md border border-line dark:border-lineDark bg-paper dark:bg-paperDark p-3 space-y-2">
                <p className="text-sm text-ink dark:text-inkDark">
                  Make <strong>{confirm.label}</strong> the owner? You&apos;ll lose access to the shared {kind}.
                  {resolved?.local
                    ? ` Your local ${kind} stays on this device as a separate ${kind}.`
                    : ` It will be removed from your cloud files.`}
                </p>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    onClick={async () => {
                      const c = confirm;
                      setConfirm(null);
                      await c.run();
                    }}
                  >
                    Transfer ownership
                  </Button>
                </div>
              </div>
            )}

            {confirm?.kind === "stop" && (
              <div className="rounded-md border border-line dark:border-lineDark bg-paper dark:bg-paperDark p-3 space-y-2">
                <p className="text-sm text-ink dark:text-inkDark">
                  Remove everyone&apos;s access{linkToken ? " and turn off the view-only link" : ""}? People you added will be notified.
                </p>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setConfirm(null)} disabled={busy}>Cancel</Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy}
                    onClick={() => {
                      setConfirm(null);
                      const id = resolved?.resourceId;
                      if (id)
                        void run(async () => {
                          if (linkToken) await collabApi.revokeLink(id);
                          await collabApi.stopSharing(id);
                        }, "Sharing stopped.");
                    }}
                  >
                    Stop sharing
                  </Button>
                </div>
              </div>
            )}

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            {notice && !error && <p className="text-xs text-graphite dark:text-graphiteDark">{notice}</p>}

            {isOwner && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark mb-1.5">View-only link</p>
                {linkToken ? (
                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <Input
                        readOnly
                        value={viewLinkUrl(linkToken)}
                        onFocus={(e) => e.currentTarget.select()}
                        aria-label="View-only link"
                        className="flex-1 text-xs"
                      />
                      <Button variant="primary" onClick={handleCopyLink} disabled={busy}>
                        {copied ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copied ? "Copied" : "Copy"}</span>
                      </Button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-graphite dark:text-graphiteDark">
                        Anyone with this link can view this {kind}, without an account. They can&apos;t edit it.
                      </p>
                      <Button size="sm" variant="ghost" className="text-red-600 dark:text-red-400 shrink-0" disabled={busy} onClick={handleRevokeLink}>
                        Turn off
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-graphite dark:text-graphiteDark">
                      Let anyone with the link view this {kind}, without an account.
                    </p>
                    <Button size="sm" variant="ghost" className="shrink-0" disabled={busy} onClick={handleCreateLink}>
                      <Link2 size={13} />
                      <span>Create link</span>
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div>
              <p className="text-[11px] uppercase tracking-wide text-graphite dark:text-graphiteDark mb-1.5">People with access</p>
              {people.length === 0 ? (
                <p className="text-xs text-graphite dark:text-graphiteDark">Not shared with anyone yet.</p>
              ) : (
                <ul className="max-h-64 overflow-y-auto zn-scroll -mx-1">
                  {people.map((p) => {
                    const isSelf = p.user_id === selfId;
                    const color = colorFor(p.user_id, p.color);
                    const canManage = isOwner && p.permission !== "owner" && !p.inherited;
                    return (
                      <li key={`${p.user_id}-${p.inherited ? "i" : "d"}`} className="flex items-center gap-2 px-1 py-1.5">
                        <CollabColorPicker
                          color={color}
                          label={isSelf ? "Change your colour" : `Change ${p.display_name}'s colour on your screen`}
                          onChange={(c) => {
                            if (isSelf) {
                              setMyColor(c);
                              void collabApi.setColor(c).catch(() => undefined);
                            } else setOverride(p.user_id, c);
                          }}
                          onReset={!isSelf && overrides[p.user_id] ? () => setOverride(p.user_id, null) : undefined}
                        />
                        <Avatar name={p.display_name} avatarUrl={p.avatar_url} color={color} size={24} />
                        <span className="flex-1 min-w-0">
                          <span className="block truncate text-sm text-ink dark:text-inkDark">
                            {p.display_name || "Unknown"}
                            {isSelf && <span className="text-graphite dark:text-graphiteDark"> (you)</span>}
                          </span>
                          {p.inherited && (
                            <span className="block text-[11px] text-graphite dark:text-graphiteDark">via shared folder “{p.via}”</span>
                          )}
                        </span>
                        {canManage ? (
                          <>
                            <Select
                              value={p.permission}
                              options={PERMISSION_OPTIONS}
                              onChange={(v) => handleChangePermission(p, v as Permission)}
                              aria-label={`Permission for ${p.display_name}`}
                            />
                            <button
                              type="button"
                              title="Remove access"
                              aria-label={`Remove ${p.display_name}`}
                              disabled={busy}
                              onClick={() => {
                                const id = resolved?.resourceId;
                                if (id) void run(() => collabApi.unshare(id, p.user_id), `Removed ${p.display_name}.`);
                              }}
                              className="text-graphite hover:text-red-600 dark:text-graphiteDark dark:hover:text-red-400 disabled:opacity-40"
                            >
                              <X size={14} />
                            </button>
                          </>
                        ) : (
                          <span className="text-xs text-graphite dark:text-graphiteDark">{PERMISSION_LABEL[p.permission]}</span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex justify-between items-center pt-1 border-t border-line dark:border-lineDark">
              <span className="text-[11px] text-graphite dark:text-graphiteDark">
                {myPermission ? `Your access: ${PERMISSION_LABEL[myPermission]}` : " "}
              </span>
              {isOwner && (direct.length > 0 || linkToken) && (
                <Button size="sm" variant="ghost" className="text-red-600 dark:text-red-400" disabled={busy} onClick={() => setConfirm({ kind: "stop" })}>
                  Stop sharing
                </Button>
              )}
              {!isOwner && selfShare && selfId && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-600 dark:text-red-400"
                  disabled={busy}
                  onClick={() => {
                    const id = resolved?.resourceId;
                    if (id) void run(async () => {
                      await collabApi.unshare(id, selfId);
                      onClose();
                    });
                  }}
                >
                  Leave
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
