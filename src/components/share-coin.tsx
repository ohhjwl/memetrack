import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { coinPagePath } from "@/lib/coin-page-core";

/**
 * Share a coin: the public coin page link (`/c/<chain>/<address>`), which opens without sign-in
 * and shows a price card in X / Telegram / Discord previews. Uses the phone's share sheet when
 * there is one, else copies the link.
 */
export function ShareCoinButton({ chain, address, symbol }: { chain: string; address: string; symbol: string }) {
  async function share() {
    // Coins made on MemeTrack have no public price page; their link opens the desk.
    const made = chain === "paper";
    const url = `${window.location.origin}${made ? `/app?coin=paper:${address}` : coinPagePath(chain, address)}`;
    const text = `$${symbol} on MemeTrack`;
    if (typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title: text, text, url });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Coin link copied", { description: made ? "It opens this paper coin on the desk." : "It opens without sign-in and shows a price card when posted." });
    } catch {
      toast("Couldn't copy the link", { description: url });
    }
  }

  return (
    <button
      type="button"
      onClick={() => void share()}
      aria-label={`Share ${symbol}`}
      title="Share a link to this coin"
      className="tap grid size-9 place-items-center rounded-full border border-line text-muted hover:bg-raise hover:text-fg"
    >
      <Share2 className="size-4" aria-hidden="true" />
    </button>
  );
}
