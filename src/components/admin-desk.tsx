import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { moderateAccount, saveProfile, searchAccounts, type AccountRow, type Me } from "@/lib/accounts";
import { ACCOUNT_FILTERS, PAGE_SIZE, pageLabel, type AccountFilter } from "@/lib/account-search-core";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { FeeAccountCard } from "@/components/fee-account-card";
import { RevenueDesk } from "@/components/revenue-desk";
import { createResetLink } from "@/lib/password-reset";
import { expiresIn } from "@/lib/password-reset-core";
import { LaunchReadiness } from "@/components/launch-readiness";
import { SeasonAdminDesk } from "@/components/season-admin";
import { SiteControlsCard } from "@/components/site-controls-card";
import { ErrorsDesk } from "@/components/errors-desk";
import { GrowthDesk } from "@/components/growth-desk";
import { FeedbackDesk } from "@/components/feedback";
import { NewsCard } from "@/components/news-card";

function shrinkAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const size = 96;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("no canvas"));
        return;
      }
      const scale = Math.max(size / img.width, size / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      URL.revokeObjectURL(url);
      let quality = 0.72;
      let data = canvas.toDataURL("image/jpeg", quality);
      while (data.length > 110_000 && quality > 0.35) {
        quality -= 0.12;
        data = canvas.toDataURL("image/jpeg", quality);
      }
      if (data.length > 120_000) {
        reject(new Error("too big"));
        return;
      }
      resolve(data);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("bad image"));
    };
    img.src = url;
  });
}

export function ProfileCard({ me, onSaved }: { me: Me; onSaved: (me: Me) => void }) {
  const [handle, setHandle] = useState(me.handle);
  const [bio, setBio] = useState(me.bio);
  const [location, setLocation] = useState(me.location);
  const [displayName, setDisplayName] = useState(me.displayName);
  const [avatar, setAvatar] = useState(me.avatar);
  const save = useServerFn(saveProfile);

  useEffect(() => {
    setHandle(me.handle);
    setBio(me.bio);
    setLocation(me.location);
    setDisplayName(me.displayName);
    setAvatar(me.avatar);
  }, [me]);

  return (
    <section className="w-full rounded-2xl border border-line bg-panel p-5">
      <div className="flex items-center gap-3">
        {avatar ? (
          <img src={avatar} alt="" className="size-16 rounded-full object-cover" />
        ) : (
          <span className="grid size-16 place-items-center rounded-full bg-chip font-display text-2xl font-bold ring-1 ring-inset ring-fg/10">{(displayName || handle || me.name || "?").slice(0, 1).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Your profile</h2>
          <p className="truncate text-xs text-faint">{me.email || "Signed in"} · {me.role === "admin" ? "Admin" : "Member"}</p>
          <p className="mt-1 text-xs text-muted">{me.followers} followers · {me.following} following</p>
        </div>
      </div>
      <label className="mt-3 flex h-11 cursor-pointer items-center justify-center rounded-xl border border-dashed border-line text-sm text-muted focus-within:border-up focus-within:text-fg hover:border-faint hover:text-fg">
        {avatar ? "Change picture" : "Add a profile picture"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void shrinkAvatar(file).then(setAvatar).catch(() => toast("Use a smaller image"));
          }}
        />
      </label>
      {avatar ? (
        <button type="button" className="mt-1 h-8 px-1 text-xs text-faint hover:text-fg" onClick={() => setAvatar("")}>
          Remove picture
        </button>
      ) : null}
      <div className="mt-3 grid gap-2.5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Display name</span>
          <input value={displayName} onChange={(event) => setDisplayName(event.target.value.slice(0, 40))} placeholder="Shown on the leaderboard" maxLength={40} className="h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Handle</span>
          <input value={handle} onChange={(event) => setHandle(event.target.value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 24))} placeholder="letters, numbers and _" autoCapitalize="none" spellCheck={false} className="h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Location</span>
          <input value={location} onChange={(event) => setLocation(event.target.value.slice(0, 48))} placeholder="Optional" className="h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none" />
        </label>
        <label className="block">
          <span className="mb-1 flex justify-between text-xs font-medium text-muted">
            <span>Bio</span>
            <span className="tabular-nums text-faint" aria-hidden>{bio.length}/280</span>
          </span>
          <textarea value={bio} onChange={(event) => setBio(event.target.value.slice(0, 280))} placeholder="Optional" rows={3} className="w-full rounded-2xl border border-line bg-raise px-3 py-2 text-sm outline-none" />
        </label>
      </div>
      <button
        type="button"
        onClick={() => {
          void save({ data: { handle, bio, location, displayName, avatar } })
            .then((result) => {
              if (!result.ok) {
                toast(result.reason);
                return;
              }
              onSaved({ ...me, handle, bio, location, displayName, avatar });
              toast("Profile saved");
            })
            .catch(() => toast("Could not save the profile"));
        }}
        className="mt-3 h-11 rounded-full bg-fg px-5 text-sm font-semibold text-bg"
      >
        Save profile
      </button>
    </section>
  );
}

export function AdminDesk({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<AccountRow[]>([]);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"accounts" | "revenue" | "launch" | "seasons" | "errors" | "growth" | "feedback">("accounts");
  const load = useServerFn(searchAccounts);
  const mod = useServerFn(moderateAccount);
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<AccountFilter>("all");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Search as you type, after a short pause.
  useEffect(() => {
    const id = window.setTimeout(() => {
      setQ(query.trim());
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(id);
  }, [query]);

  function refresh() {
    setLoading(true);
    void load({ data: { q, filter, offset } })
      .then((res) => {
        setRows(res.rows);
        setTotal(res.total);
      })
      .catch(() => setError("Only an admin can open this."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh reads these same values
  }, [load, q, filter, offset]);

  function act(userId: string, patch: { banned?: boolean; plan?: string; clearBio?: boolean }) {
    void mod({ data: { userId, ...patch } }).then(() => {
      toast("Updated");
      refresh();
    }).catch(() => toast("Could not update that account"));
  }

  const tabs = (
    <div role="tablist" aria-label="Admin" className="flex rounded-full border border-line bg-raise p-0.5">
      {(["accounts", "growth", "revenue", "launch", "seasons", "errors", "feedback"] as const).map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          onClick={() => setTab(id)}
          className={cn("h-7 rounded-full px-3 text-xs font-medium", tab === id ? "bg-hot text-bg" : "text-muted hover:text-fg")}
        >
          {id === "accounts" ? "Accounts" : id === "growth" ? "Growth" : id === "revenue" ? "Revenue" : id === "launch" ? "Launch" : id === "seasons" ? "Seasons" : id === "errors" ? "Errors" : "Feedback"}
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
      <div className={cn("mx-auto flex flex-col gap-3", tab === "accounts" ? "max-w-3xl" : "max-w-5xl")}>
        <div className="flex items-center justify-between gap-2">
          {error ? <span /> : tabs}
          <button type="button" className="h-8 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg" onClick={onClose}>
            Done
          </button>
        </div>
        {error ? <p className="text-sm text-down">{error}</p> : null}
        {!error && tab === "revenue" ? <RevenueDesk /> : null}
        {!error && tab === "launch" ? <LaunchReadiness /> : null}
        {!error && tab === "seasons" ? <SeasonAdminDesk /> : null}
        {!error && tab === "errors" ? <ErrorsDesk /> : null}
        {!error && tab === "growth" ? <GrowthDesk /> : null}
        {!error && tab === "feedback" ? <FeedbackDesk /> : null}
        {!error && tab === "accounts" ? (
          <>
            <div>
              <h2 className="font-display text-[1.625rem] font-bold leading-tight tracking-[-0.03em]">Accounts</h2>
              <p className="text-sm text-muted">The first account is the admin. Ban an account, clear a bio, or set a plan by hand. A plan set here has no end date and replaces any paid time.</p>
            </div>
        {rows.length > 0 || q || filter !== "all" ? <SiteControlsCard /> : null}
        {rows.length > 0 || q || filter !== "all" ? <FeeAccountCard /> : null}
        {rows.length > 0 || q || filter !== "all" ? <NewsCard /> : null}
        <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-2 bg-bg/95 px-1 py-2 backdrop-blur">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search email, name, @handle or user id"
            aria-label="Search accounts"
            className="h-11 w-full rounded-xl border border-line bg-raise px-3 text-sm outline-none focus:border-faint"
          />
          <div className="flex flex-wrap items-center gap-1">
            {ACCOUNT_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                  setOffset(0);
                }}
                className={cn("h-8 rounded-full px-3 text-xs font-medium", filter === f.id ? "bg-fg text-bg" : "border border-line text-muted hover:bg-raise")}
              >
                {f.label}
              </button>
            ))}
            <span className="ml-auto text-xs tabular-nums text-faint" aria-live="polite">
              {loading ? "Loading…" : pageLabel(offset, rows.length, total)}
            </span>
          </div>
        </div>
        {!loading && rows.length === 0 ? <p className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">No accounts match.</p> : null}
        {rows.map((row) => (
          <article key={row.userId} className="rounded-2xl border border-line bg-panel p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold">{row.name}</p>
              <p className="text-xs text-faint">
                {row.role}
                {row.banned ? " · banned" : ""}
                {` · ${row.plan}`}
                {row.planUntil && row.plan !== "free"
                  ? ` · ${row.planSource === "stripe" ? "paid by card" : row.planSource === "referral" ? "referral days" : "paid by crypto"} until ${new Date(row.planUntil).toLocaleDateString()}`
                  : ""}
                {row.requestedPlan ? ` · asked ${row.requestedPlan} ${row.requestedTerm}` : ""}
              </p>
            </div>
            <p className="text-xs text-muted">{row.email}</p>
            <p className="mt-1 text-sm">{row.handle ? `@${row.handle}` : "No handle"}{row.bio ? ` — ${row.bio}` : ""}</p>
            {row.role !== "admin" ? (
              <div className="mt-2 flex flex-wrap gap-1">
                <button type="button" onClick={() => act(row.userId, { banned: !row.banned })} className="h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                  {row.banned ? "Unban" : "Ban"}
                </button>
                {(["free", "starter", "desk", "unlimited"] as const).map((plan) => (
                  <button key={plan} type="button" onClick={() => act(row.userId, { plan })} className={cn("h-8 rounded-full px-3 text-xs font-medium", row.plan === plan ? "bg-fg text-bg" : "border border-line hover:bg-raise")}>
                    {plan}
                  </button>
                ))}
                <button type="button" onClick={() => act(row.userId, { clearBio: true })} className="h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line">
                  Clear bio
                </button>
                <ResetLinkButton userId={row.userId} />
              </div>
            ) : null}
          </article>
        ))}
        {total > PAGE_SIZE ? (
          <div className="flex items-center justify-between gap-2 py-1">
            <button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} className="h-9 rounded-full border border-line px-4 text-xs font-medium text-muted hover:bg-raise disabled:opacity-40">
              Newer
            </button>
            <span className="text-xs tabular-nums text-faint">{pageLabel(offset, rows.length, total)}</span>
            <button type="button" disabled={offset + rows.length >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)} className="h-9 rounded-full border border-line px-4 text-xs font-medium text-muted hover:bg-raise disabled:opacity-40">
              Older
            </button>
          </div>
        ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Makes a one-time password reset link to send the owner by hand, for people who can't get the reset email. */
function ResetLinkButton({ userId }: { userId: string }) {
  const make = useServerFn(createResetLink);
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);

  function copy(url: string) {
    void navigator.clipboard
      .writeText(url)
      .then(() => toast("Reset link copied"))
      .catch(() => toast("Select the link and copy it"));
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void make({ data: { userId } })
            .then((res) => {
              if (!res.ok) {
                toast(res.reason);
                return;
              }
              const url = `${window.location.origin}${res.path}`;
              setLink({ url, expiresAt: res.expiresAt });
              copy(url);
            })
            .catch(() => toast("Could not make a reset link"))
            .finally(() => setBusy(false));
        }}
        className="h-8 rounded-full bg-chip px-3.5 text-xs font-medium hover:bg-line disabled:opacity-40"
      >
        {link ? "New reset link" : "Password reset link"}
      </button>
      {link ? (
        <div className="mt-1 w-full rounded-xl border border-line bg-raise p-2.5 text-xs">
          <p className="text-muted">
            Works once, expires {expiresIn(link.expiresAt)}. Only send it to the owner after checking it's them (for example, a message from their account email). Making a new link cancels this one.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <input readOnly value={link.url} aria-label="Reset link" onFocus={(event) => event.currentTarget.select()} className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-bg px-2 font-mono text-[11px] outline-none" />
            <button type="button" onClick={() => copy(link.url)} className="h-8 shrink-0 rounded-full bg-fg px-3 text-xs font-semibold text-bg">
              Copy
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
