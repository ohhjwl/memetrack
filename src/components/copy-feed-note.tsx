import { useState } from "react";
import { toast } from "sonner";
import type { CopySource } from "@/components/copy-desk";
import { feedText, type CopyFeed } from "@/lib/copy-feed-core";
import { walletFromText } from "@/lib/copy-trade-core";
import { useFeedClock } from "@/lib/use-feed-clock";
import { cn } from "@/lib/utils";

/** Live / Paused / Off, for copying pump.fun and Fomo traders. */
export function FeedChip({ feed, now }: { feed: CopyFeed; now: number }) {
  const { live, label } = feedText(feed, now);
  const waiting = feed.status === "waiting" || feed.status === "off";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold",
        live ? "bg-up/15 text-up" : waiting ? "bg-chip text-muted" : "bg-down/15 text-down",
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", live ? "bg-up" : waiting ? "bg-faint" : "bg-down")} />
      {label}
    </span>
  );
}

/** Copy someone from the chain: needs no trade feed, only their Solana wallet. */
export function CopyByWallet({ label, id, onCopy }: { /** Who it is, when known. */ label: string; id: string; onCopy: (source: CopySource) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const wallet = walletFromText(text);
        if (!wallet) {
          toast("That isn't a Solana wallet", { description: "Paste the address, or the link to their pump.fun or Solscan page if it has the address in it." });
          return;
        }
        setText("");
        onCopy({ kind: "wallet", id: wallet, label });
      }}
    >
      <label className="sr-only" htmlFor={id}>
        Their Solana wallet or pump.fun link
      </label>
      <input
        id={id}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Wallet or pump.fun link"
        autoComplete="off"
        spellCheck={false}
        className="h-10 w-full min-w-0 rounded-xl border border-line bg-raise px-3 text-sm outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-hot/50"
      />
      <button type="submit" className="h-10 shrink-0 rounded-xl bg-hot px-4 text-sm font-bold text-bg hover:opacity-90">
        Copy
      </button>
    </form>
  );
}

/** Under the copy panel on a pump.fun / Fomo profile: is copying live, and what to do when it isn't. */
export function ProfileFeedNote({ feed, canCopy, copying, label, name, onCopy }: { feed?: CopyFeed; canCopy: boolean; /** You copy this trader. */ copying: boolean; label: string; name: string; onCopy: (source: CopySource) => void }) {
  const now = useFeedClock();
  if (!canCopy) {
    return (
      <section aria-label="Copy by wallet" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
        <h2 className="font-display text-lg font-bold tracking-tight">Copy by wallet</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          This works today. If you know the Solana wallet this {label} trader uses, MemeTrack can copy its trades straight from the chain.
        </p>
        <CopyByWallet id="profile-copy-wallet" label={name.slice(0, 24)} onCopy={onCopy} />
      </section>
    );
  }
  if (!copying || !feed) return null;
  return (
    <section aria-label="Copy status" className="rounded-2xl border border-line bg-panel p-4" role="status">
      <p className="flex items-center justify-between gap-3 text-sm font-semibold">
        Copying {name}
        <FeedChip feed={feed} now={now} />
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">{feedText(feed, now).detail}</p>
    </section>
  );
}
