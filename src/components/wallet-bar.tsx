import { useEffect, useState } from "react";
import { toast } from "sonner";
import { availableWallets, type WalletKind } from "@/lib/jupiter";
import { shortAddr } from "@/lib/utils";

export type SavedWallet = { address: string; label: string };

export function WalletBar({
  wallets,
  active,
  sol,
  onConnect,
  onSelect,
  onAdd,
  onRename,
  onRemove,
  onDisconnect,
  onRefresh,
}: {
  wallets: SavedWallet[];
  active: string | null;
  sol: number;
  onConnect: (kind: WalletKind) => Promise<void>;
  onSelect: (address: string) => void;
  onAdd: (address: string, label: string) => void;
  onRename: (address: string, label: string) => void;
  onRemove: (address: string) => void;
  onDisconnect: () => Promise<void>;
  onRefresh: () => void;
}) {
  const [choices, setChoices] = useState<{ id: WalletKind; name: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState("");
  const [label, setLabel] = useState("");

  useEffect(() => {
    setChoices(availableWallets());
  }, [open]);

  const current = wallets.find((row) => row.address === active) ?? null;

  async function connect(kind: WalletKind) {
    try {
      await onConnect(kind);
      setOpen(false);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Wallet connection was cancelled.");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 max-w-[11rem] shrink-0 items-center gap-1.5 rounded-full border border-line bg-raise px-3 text-xs font-semibold text-fg hover:border-faint hover:bg-chip"
      >
        <span className={`size-1.5 shrink-0 rounded-full ${current ? "bg-up" : "bg-faint"}`} />
        <span className="truncate tabular-nums">
          {current ? `${current.label} · ${sol.toFixed(3)} SOL` : wallets.length ? `${wallets.length} wallets` : "Connect"}
        </span>
      </button>
      {open ? (
        <dialog open className="fixed inset-0 z-40 grid h-dvh w-full max-w-none place-items-end bg-bg/70 p-3 backdrop-blur-sm sm:place-items-center" onClick={() => setOpen(false)}>
          <div
            className="shadow-pop max-h-[min(100dvh-1.5rem,40rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-panel p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl tracking-tight">Wallets</h2>
              <button type="button" aria-label="Close wallets" onClick={() => setOpen(false)} className="grid size-8 place-items-center rounded-full text-lg leading-none text-muted hover:bg-raise hover:text-fg">
                ×
              </button>
            </div>
            <p className="mt-1 text-sm text-muted">
              Save up to eight addresses. The active one is what the ticket buys and sells from. You still sign in your own wallet.
            </p>
            <div className="mt-3 space-y-2">
              {wallets.length === 0 ? <p className="rounded-xl border border-line/60 bg-raise px-3.5 py-3 text-sm text-faint">No wallets yet.</p> : null}
              {wallets.map((row) => {
                const on = row.address === active;
                return (
                  <div key={row.address} className={`rounded-xl border px-3.5 py-2.5 ${on ? "border-pay/60 bg-raise" : "border-line bg-raise"}`}>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => onSelect(row.address)} className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-sm font-semibold">{row.label || "Wallet"}</span>
                        <span className="block truncate font-mono text-xs text-faint">{shortAddr(row.address)}</span>
                      </button>
                      {on ? <span className="text-xs font-semibold text-pay">Active</span> : null}
                    </div>
                    {on ? <p className="mt-1 text-sm tabular-nums">{sol.toFixed(4)} SOL</p> : null}
                    <input
                      value={row.label}
                      aria-label="Wallet name"
                      onChange={(event) => onRename(row.address, event.target.value)}
                      className="mt-2 h-8 w-full rounded-lg border border-line bg-raise px-2 text-xs outline-none"
                    />
                    <button type="button" onClick={() => onRemove(row.address)} className="mt-2 text-xs text-faint">
                      Remove
                    </button>
                  </div>
                );
              })}
            </div>
            <p className="eyebrow mt-5">Connect a browser wallet</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(choices.length ? choices : [{ id: "phantom" as const, name: "Phantom" }, { id: "solflare" as const, name: "Solflare" }, { id: "backpack" as const, name: "Backpack" }]).map((wallet) => (
                <button key={wallet.id} type="button" onClick={() => void connect(wallet.id)} className="h-10 rounded-xl border border-line bg-raise text-xs font-semibold hover:border-faint hover:bg-chip">
                  {wallet.name}
                </button>
              ))}
            </div>
            <form
              className="mt-3 space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                onAdd(paste, label);
                setPaste("");
                setLabel("");
              }}
            >
              <p className="eyebrow pt-2">Or paste an address</p>
              <input
                value={label}
                onChange={(event) => setLabel(event.target.value.slice(0, 24))}
                placeholder="Name"
                className="h-10 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none"
              />
              <input
                value={paste}
                onChange={(event) => setPaste(event.target.value.trim())}
                placeholder="Solana address"
                className="h-10 w-full rounded-xl border border-line bg-raise px-3 font-mono text-xs outline-none"
              />
              <button type="submit" className="h-10 w-full rounded-xl bg-fg text-sm font-semibold text-bg hover:opacity-90">
                Add wallet
              </button>
            </form>
            {active ? (
              <div className="mt-4 rounded-xl bg-raise p-3">
                <p className="text-xs text-faint">Add SOL to the active wallet. It stays in that wallet.</p>
                <p className="mt-2 break-all font-mono text-xs">{active}</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    className="h-9 rounded-xl bg-pay text-xs font-semibold text-bg"
                    onClick={() => {
                      void navigator.clipboard.writeText(active);
                      toast("Address copied");
                    }}
                  >
                    Copy
                  </button>
                  <button type="button" className="h-9 rounded-xl border border-line text-xs font-medium hover:bg-chip" onClick={onRefresh}>
                    Refresh
                  </button>
                  <button
                    type="button"
                    className="h-9 rounded-xl border border-line text-xs text-muted hover:bg-chip hover:text-fg"
                    onClick={() => {
                      void onDisconnect();
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </dialog>
      ) : null}
    </>
  );
}
