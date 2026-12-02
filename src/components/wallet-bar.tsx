import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { availableWallets, type WalletKind } from "@/lib/jupiter";
import { useModal } from "@/lib/a11y";
import { LABEL_MAX, MAX_WALLETS, checkAddress, type SavedWallet } from "@/lib/saved-wallets-core";
import type { AddResult, WalletSync } from "@/lib/use-saved-wallets";
import { cn, shortAddr } from "@/lib/utils";

export type { SavedWallet } from "@/lib/saved-wallets-core";

const FALLBACK_KINDS: { id: WalletKind; name: string }[] = [
  { id: "phantom", name: "Phantom" },
  { id: "solflare", name: "Solflare" },
  { id: "backpack", name: "Backpack" },
];

export type WalletActions = {
  wallets: SavedWallet[];
  active: string | null;
  /** Address of the browser wallet connected right now, if any. */
  linked: string | null;
  sol: number;
  sync: WalletSync;
  signedIn: boolean;
  onRetrySync: () => void;
  onConnect: (kind: WalletKind, name: string) => Promise<void>;
  onSelect: (address: string) => void;
  onAdd: (address: string, label: string) => Promise<AddResult>;
  onRename: (address: string, label: string) => Promise<boolean>;
  onRemove: (address: string) => void;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
};

/** The header chip. Opens the wallet manager in a modal (Escape, focus trap and focus return via useModal). */
export function WalletBar(props: WalletActions) {
  const { wallets, active, sol } = props;
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelStep = useRef<(() => boolean) | null>(null);
  const titleId = useId();
  useModal(panelRef, open, () => {
    if (cancelStep.current?.()) return;
    setOpen(false);
  });

  const current = wallets.find((row) => row.address === active) ?? null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={current ? `Wallets. Active: ${current.label || "Wallet"}, ${sol.toFixed(3)} SOL` : "Wallets. Connect a wallet"}
        className="inline-flex h-8 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-full border border-line bg-raise px-3 text-xs font-semibold text-fg hover:border-faint hover:bg-chip"
      >
        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${current ? "bg-up" : "bg-faint"}`} />
        <span className="truncate tabular-nums">
          {current ? `${current.label} · ${sol.toFixed(3)} SOL` : wallets.length ? `${wallets.length} wallets` : "Connect"}
        </span>
      </button>
      {open ? (
        <div className="fixed inset-0 z-40 grid h-dvh w-full place-items-end bg-bg/70 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:place-items-center" onClick={() => setOpen(false)}>
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className="shadow-pop max-h-[min(100dvh-1.5rem,44rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-panel p-5 outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id={titleId} className="font-display font-bold text-2xl tracking-[-0.03em]">
                Wallets
              </h2>
              <button
                type="button"
                aria-label="Close wallets"
                onClick={() => setOpen(false)}
                className="tap grid size-9 place-items-center rounded-full text-lg leading-none text-muted hover:bg-raise hover:text-fg"
              >
                <span aria-hidden>×</span>
              </button>
            </div>
            <WalletManager {...props} cancelStep={cancelStep} />
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * Add, name, switch and delete saved wallets, and connect a browser wallet.
 * Used in the header Wallets dialog and in Settings > Wallets.
 */
export function WalletManager({
  wallets,
  active,
  linked,
  sol,
  sync,
  signedIn,
  onRetrySync,
  onConnect,
  onSelect,
  onAdd,
  onRename,
  onRemove,
  onDisconnect,
  onRefresh,
  onConnected,
  cancelStep,
}: WalletActions & { onConnected?: () => void; cancelStep?: { current: (() => boolean) | null } }) {
  const [choices, setChoices] = useState<{ id: WalletKind; name: string }[]>([]);
  const [paste, setPaste] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<{ text: string; secret: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const ids = useId();
  const stepRef = useRef({ editing, confirming });
  stepRef.current = { editing, confirming };

  useEffect(() => {
    setChoices(availableWallets());
  }, []);

  // Escape backs out of a rename or a delete before it closes the dialog around this.
  useEffect(() => {
    if (!cancelStep) return;
    cancelStep.current = () => {
      if (!stepRef.current.editing && !stepRef.current.confirming) return false;
      setEditing(null);
      setConfirming(null);
      return true;
    };
    return () => {
      cancelStep.current = null;
    };
  }, [cancelStep]);

  const full = wallets.length >= MAX_WALLETS;

  async function connect(kind: WalletKind, name: string) {
    setBusy(kind);
    try {
      await onConnect(kind, name);
      onConnected?.();
    } catch (err) {
      toast(err instanceof Error && err.message ? err.message : "Wallet connection was cancelled.");
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    const check = checkAddress(paste);
    if (!check.ok) {
      setError({ text: check.reason, secret: check.secret });
      // Never keep a secret on screen or in state longer than needed.
      if (check.secret) setPaste("");
      return;
    }
    setBusy("paste");
    const result = await onAdd(check.address, label);
    setBusy(null);
    if (!result.ok) {
      setError({ text: result.reason, secret: Boolean(result.secret) });
      return;
    }
    setPaste("");
    setLabel("");
    setError(null);
    toast("Wallet added");
  }

  const syncNote =
    sync === "account"
      ? "Saved to your account, so they show up wherever you sign in."
      : sync === "loading"
        ? "Loading your saved wallets…"
        : sync === "error"
          ? null
          : signedIn
            ? "Saved on this device."
            : "Saved on this device. Sign in to keep them on your account.";

  return (
    <div>
      <p className="mt-1 text-sm text-muted">
        The active wallet is what the ticket buys and sells from. You still sign every trade in your own wallet.
      </p>
      {syncNote ? <p className="mt-1 text-xs text-faint">{syncNote}</p> : null}
      {sync === "error" ? (
        <p role="alert" className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-line bg-raise px-3 py-2 text-xs text-muted">
          <span>Couldn't reach your account. Changes are kept on this device for now.</span>
          <button type="button" onClick={onRetrySync} className="shrink-0 font-semibold text-fg underline-offset-2 hover:underline">
            Try again
          </button>
        </p>
      ) : null}

      <div className="mt-3 flex items-baseline justify-between">
        <p className="eyebrow">Your wallets</p>
        <p className="text-xs tabular-nums text-faint">
          {wallets.length} of {MAX_WALLETS}
        </p>
      </div>
      <ul className="mt-2 space-y-2" aria-label="Saved wallets">
        {wallets.length === 0 ? (
          <li className="rounded-xl border border-line/60 bg-raise px-3.5 py-3 text-sm text-faint">
            No wallets yet. Connect one or paste an address below.
          </li>
        ) : null}
        {wallets.map((row) => (
          <WalletRow
            key={row.address}
            row={row}
            on={row.address === active}
            linked={row.address === linked}
            sol={sol}
            editing={editing === row.address}
            confirming={confirming === row.address}
            onSelect={() => onSelect(row.address)}
            onEdit={() => {
              setConfirming(null);
              setEditing(row.address);
            }}
            onRename={async (next) => {
              setEditing(null);
              if (next.trim() && next.trim() !== row.label) {
                const ok = await onRename(row.address, next);
                if (!ok) toast("Saved on this device. Your account will catch up when it reconnects.");
              }
            }}
            onCancelEdit={() => setEditing(null)}
            onAskDelete={() => {
              setEditing(null);
              setConfirming(row.address);
            }}
            onCancelDelete={() => setConfirming(null)}
            onDelete={() => {
              setConfirming(null);
              onRemove(row.address);
            }}
          />
        ))}
      </ul>

      <p className="eyebrow mt-5">Connect a browser wallet</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {(choices.length ? choices : FALLBACK_KINDS).map((wallet) => (
          <button
            key={wallet.id}
            type="button"
            disabled={busy != null || full}
            onClick={() => void connect(wallet.id, wallet.name)}
            className="h-10 rounded-xl border border-line bg-raise text-xs font-semibold hover:border-faint hover:bg-chip disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === wallet.id ? "Connecting…" : wallet.name}
          </button>
        ))}
      </div>
      {choices.length === 0 ? (
        <p className="mt-1.5 text-xs text-faint">No wallet extension found in this browser. You can still paste an address.</p>
      ) : null}

      <form
        className="mt-3 space-y-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="eyebrow pt-2">Or paste a public address</p>
        <label htmlFor={`${ids}-label`} className="sr-only">
          Wallet name (optional)
        </label>
        <input
          id={`${ids}-label`}
          value={label}
          maxLength={LABEL_MAX}
          autoComplete="off"
          onChange={(event) => setLabel(event.target.value.slice(0, LABEL_MAX))}
          placeholder="Name (optional)"
          className="h-10 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none placeholder:text-faint focus-visible:border-faint"
        />
        <label htmlFor={`${ids}-address`} className="sr-only">
          Solana address
        </label>
        <input
          id={`${ids}-address`}
          value={paste}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${ids}-error` : undefined}
          onChange={(event) => {
            setPaste(event.target.value);
            if (error) setError(null);
          }}
          placeholder="Solana address"
          className={cn(
            "h-10 w-full rounded-xl border bg-raise px-3 font-mono text-xs outline-none placeholder:font-sans placeholder:text-faint focus-visible:border-faint",
            error ? "border-down/70" : "border-line",
          )}
        />
        {error ? (
          <p id={`${ids}-error`} role="alert" className={cn("text-xs", error.secret ? "rounded-lg bg-down/10 px-2.5 py-2 font-semibold text-down" : "text-down")}>
            {error.text}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy != null || full || !paste.trim()}
          className="h-10 w-full rounded-xl bg-fg text-sm font-semibold text-bg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {full ? `${MAX_WALLETS} wallets saved. Delete one to add another.` : busy === "paste" ? "Adding…" : "Add wallet"}
        </button>
        <p className="text-xs text-faint">Only public addresses. MemeTrack never asks for a private key or seed phrase.</p>
      </form>

      {active ? (
        <div className="mt-4 rounded-xl bg-raise p-3">
          <p className="text-xs text-faint">Add SOL to the active wallet. It stays in that wallet.</p>
          <p className="mt-2 break-all font-mono text-xs">{active}</p>
          <div className={cn("mt-2 grid gap-2", linked ? "grid-cols-3" : "grid-cols-2")}>
            <button
              type="button"
              className="h-10 rounded-xl bg-pay text-xs font-semibold text-bg"
              onClick={() => {
                void navigator.clipboard.writeText(active);
                toast("Address copied");
              }}
            >
              Copy
            </button>
            <button type="button" className="h-10 rounded-xl border border-line text-xs font-medium hover:bg-chip" onClick={onRefresh}>
              Refresh
            </button>
            {linked ? (
              <button
                type="button"
                className="h-10 rounded-xl border border-line text-xs text-muted hover:bg-chip hover:text-fg"
                onClick={() => {
                  void onDisconnect();
                }}
              >
                Disconnect
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function WalletRow({
  row,
  on,
  linked,
  sol,
  editing,
  confirming,
  onSelect,
  onEdit,
  onRename,
  onCancelEdit,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  row: SavedWallet;
  on: boolean;
  linked: boolean;
  sol: number;
  editing: boolean;
  confirming: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onRename: (label: string) => void;
  onCancelEdit: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(row.label);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!editing) return;
    done.current = false;
    setDraft(row.label);
  }, [editing, row.label]);

  useEffect(() => {
    if (confirming) deleteRef.current?.focus();
  }, [confirming]);

  function finish(save: boolean) {
    if (done.current) return;
    done.current = true;
    if (save) onRename(draft);
    else onCancelEdit();
  }

  return (
    <li className={cn("rounded-xl border px-3.5 py-2.5", on ? "border-pay/60 bg-raise" : "border-line bg-raise")}>
      <div className="flex items-center gap-2">
        {editing ? (
          <div className="min-w-0 flex-1">
            <label className="sr-only" htmlFor={`name-${row.address}`}>
              Wallet name
            </label>
            <input
              id={`name-${row.address}`}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              value={draft}
              maxLength={LABEL_MAX}
              onChange={(event) => setDraft(event.target.value.slice(0, LABEL_MAX))}
              onBlur={() => finish(true)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  finish(true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  finish(false);
                }
              }}
              className="h-8 w-full rounded-lg border border-faint bg-panel px-2 text-sm font-semibold outline-none"
            />
            <span className="mt-0.5 block truncate font-mono text-xs text-faint">{shortAddr(row.address)}</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            aria-pressed={on}
            aria-label={`${on ? "Active wallet" : "Make active"}: ${row.label}, ${row.address}`}
            className="min-w-0 flex-1 rounded-md text-left"
          >
            <span className="block truncate text-sm font-semibold">{row.label || "Wallet"}</span>
            <span className="block truncate font-mono text-xs text-faint">{shortAddr(row.address)}</span>
          </button>
        )}
        <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
          {on ? <span className="text-xs font-semibold text-pay">Active</span> : null}
          <span className={cn("text-[0.6875rem]", linked ? "text-up" : "text-faint")}>{linked ? "Connected" : row.source === "connect" ? "Not connected" : "Address only"}</span>
        </div>
      </div>
      {on ? <p className="mt-1 text-sm tabular-nums">{sol.toFixed(4)} SOL</p> : null}
      {confirming ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2" role="group" aria-label={`Delete ${row.label}?`}>
          <span className="mr-auto text-xs text-muted">Delete {row.label}? Your funds are not touched.</span>
          <button type="button" onClick={onCancelDelete} className="h-7 rounded-lg px-2.5 text-xs font-medium text-muted hover:bg-chip hover:text-fg">
            Keep
          </button>
          <button ref={deleteRef} type="button" onClick={onDelete} className="h-7 rounded-lg bg-down px-2.5 text-xs font-semibold text-bg hover:opacity-90">
            Delete
          </button>
        </div>
      ) : (
        <div className="mt-1.5 flex gap-3">
          {editing ? null : (
            <button type="button" onClick={onEdit} className="text-xs text-muted hover:text-fg" aria-label={`Rename ${row.label}`}>
              Rename
            </button>
          )}
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onAskDelete}
            className="text-xs text-muted hover:text-down"
            aria-label={`Delete ${row.label}`}
          >
            Delete
          </button>
        </div>
      )}
    </li>
  );
}
