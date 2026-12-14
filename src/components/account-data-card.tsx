import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { signOut } from "@/lib/auth/client";
import { deleteMyAccount, exportMyData } from "@/lib/account-data";
import { DELETE_PHRASE, deleteProblem, exportFileName } from "@/lib/account-data-core";

function saveJson(text: string, name: string) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Settings > Privacy & data: "Download my data" and "Delete account". */
export function AccountDataCard({ isAdmin }: { isAdmin: boolean }) {
  const exportData = useServerFn(exportMyData);
  const remove = useServerFn(deleteMyAccount);
  const [exporting, setExporting] = useState(false);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [phrase, setPhrase] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const data = await exportData();
      saveJson(data, exportFileName());
      toast("Your data is downloading");
    } catch {
      toast("Couldn't make the download. Try again.");
    } finally {
      setExporting(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const problem = deleteProblem({ password, phrase });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await remove({ data: { password, phrase } });
      if (!res.ok) {
        setError(res.reason);
        return;
      }
      toast("Your account is deleted");
      await signOut("/");
    } catch {
      setError("Couldn't delete the account. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const input = "h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none focus:border-faint";

  return (
    <section data-find="Download or delete" className="rounded-2xl border border-line bg-panel p-5">
      <h3 className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.03em]">Download or delete</h3>
      <p className="mt-1 text-sm text-muted">Get a copy of everything your account holds on our server, or delete the account for good.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void download()}
          disabled={exporting}
          className="h-10 rounded-full border border-line px-4 text-sm font-medium text-muted hover:bg-raise hover:text-fg disabled:opacity-40"
        >
          {exporting ? "Preparing…" : "Download my data"}
        </button>
        {!isAdmin ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen((value) => !value);
              setError("");
            }}
            className="h-10 rounded-full border border-down/40 px-4 text-sm font-medium text-down hover:bg-down/10"
          >
            {open ? "Keep my account" : "Delete account"}
          </button>
        ) : null}
      </div>
      {open && !isAdmin ? (
        <form onSubmit={submit} className="mt-4 grid gap-2.5 rounded-xl border border-down/30 bg-down/5 p-4">
          <p className="text-sm text-fg">This can't be undone. It deletes:</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            <li>your profile, leaderboard record, paper ledger, orders, contests and alerts</li>
            <li>your saved wallets, follows, watchlist, copy and sniper rules, and desk layout</li>
            <li>any paid time left. A card plan is cancelled now, and unused time isn't refunded</li>
          </ul>
          <p className="text-xs text-faint">Payment records are kept as long as tax law requires. Coins in your wallet are yours and aren't touched. This browser's settings and paper book stay until you clear them.</p>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Your password</span>
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-muted">Type {DELETE_PHRASE} to confirm</span>
            <input value={phrase} onChange={(event) => setPhrase(event.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} required className={input} />
          </label>
          {error ? (
            <p role="alert" className="rounded-xl bg-down/10 px-3 py-2 text-sm text-down">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="mt-1 h-11 rounded-full bg-down px-5 text-sm font-semibold text-bg disabled:opacity-40">
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        </form>
      ) : null}
      {isAdmin ? <p className="mt-3 text-xs text-faint">The admin account can't be deleted from here.</p> : null}
    </section>
  );
}
