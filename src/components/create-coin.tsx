import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, ExternalLink, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Segmented } from "@/components/controls";
import type { Token } from "@/lib/market";
import {
  DESCRIPTION_MAX,
  EMPTY_DRAFT,
  GRADUATE_AT,
  IMAGE_MAX,
  NAME_MAX,
  SUPPLIES,
  SYMBOL_MAX,
  agoLabel as ago,
  checkDraft,
  cleanSymbol,
  curvePrice,
  newCurve,
  paperToken,
  parseFirstBuy,
  quoteBuy,
  type CoinDraft,
  type DraftField,
  type MyCoins,
  type PaperCoin,
} from "@/lib/coin-maker-core";
import { createLaunch, createPaperCoin, getMyCoins, removePaperCoin, reportLaunch } from "@/lib/paper-coins";
import type { PreparedLaunch } from "@/lib/pump-launch";
import { cn, money, price, shortAddr } from "@/lib/utils";

type Kind = "paper" | "real";
const PAPER_BUYS = [0, 100, 500, 1000];
const REAL_BUYS = [0, 0.1, 0.5, 1];
/** The first-buy choice that opens the box for typing an amount. */
const CUSTOM_BUY = -1;
const SUPPLY_LABEL: Record<number, string> = { 1_000_000: "1M", 100_000_000: "100M", 1_000_000_000: "1B", 100_000_000_000: "100B" };
const field = "h-11 w-full rounded-xl border bg-raise px-3.5 text-sm outline-none placeholder:text-faint hover:border-faint focus:border-faint";
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);

/** Crop to a square and shrink until it fits. Runs in the browser, so only the small picture is sent. */
async function squarePicture(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  for (const size of [512, 400, 300, 200]) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, side);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.75]) {
      // Browsers that can't write WebP hand back a PNG, which keeps see-through pictures right.
      const url = canvas.toDataURL("image/webp", quality);
      if (url.length <= IMAGE_MAX) return url;
    }
  }
  throw new Error("too big");
}

function Coin({ image, symbol, className }: { image?: string; symbol: string; className?: string }) {
  return image ? (
    <img src={image} alt="" className={cn("shrink-0 rounded-full object-cover ring-1 ring-fg/10", className)} />
  ) : (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-chip text-sm font-semibold text-fg ring-1 ring-inset ring-fg/10", className)}>
      {(symbol || "?").slice(0, 1)}
    </span>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        {hint ? <span className="text-xs tabular-nums text-faint">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-down">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-faint">{label}</dt>
      <dd className="min-w-0 text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

type RealState =
  | { step: "form" }
  | { step: "checking" }
  | { step: "review"; ready: PreparedLaunch }
  | { step: "sending"; ready: PreparedLaunch; signature?: string }
  | { step: "done"; mint: string; signature: string; live: boolean };

/** Create a coin: a pretend one to trade on paper, or a real one on pump.fun that your wallet signs. */
export function CreateCoin({
  signedIn,
  wallet,
  paperCash,
  fresh,
  onSignIn,
  onOpen,
  onCreated,
  onRemoved,
  onClose,
}: {
  signedIn: boolean;
  wallet: string | null;
  paperCash: number;
  /** Newest paper coins from everyone. */
  fresh: Token[];
  onSignIn: () => void;
  onOpen: (token: Token) => void;
  /** A paper coin was made; buyUsd is the maker's first buy, 0 for none. */
  onCreated: (coin: PaperCoin, buyUsd: number) => void;
  onRemoved: (tokenId: string) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>("paper");
  const [draft, setDraft] = useState<CoinDraft>(EMPTY_DRAFT);
  const [showProblems, setShowProblems] = useState(false);
  const [buyUsd, setBuyUsd] = useState(0);
  const [buyPick, setBuyPick] = useState(0);
  const [buyText, setBuyText] = useState("");
  const [showBuyProblem, setShowBuyProblem] = useState(false);
  const [links, setLinks] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [real, setReal] = useState<RealState>({ step: "form" });
  const [mine, setMine] = useState<MyCoins | null>(null);
  const [asking, setAsking] = useState("");
  const saved = useRef<{ key: string; id: string; uri: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const { problems } = checkDraft(draft, kind);
  const typedBuy = parseFirstBuy(buyText);
  const buySol = buyPick === CUSTOM_BUY ? typedBuy.sol : buyPick;
  // Say what's wrong once something is typed, but don't scold an empty box.
  const buyProblem = buyPick === CUSTOM_BUY && (showBuyProblem || buyText.trim()) ? typedBuy.problem : "";
  const changeBuy = () => {
    setError("");
    setShowBuyProblem(false);
    setReal((current) => (current.step === "review" ? { step: "form" } : current));
  };
  const shown = (name: DraftField) => (showProblems ? problems[name] : undefined);
  const set = <K extends keyof CoinDraft>(key: K, value: CoinDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setError("");
    // Anything reviewed no longer matches what's typed.
    setReal((current) => (current.step === "review" ? { step: "form" } : current));
  };
  const locked = busy || real.step === "checking" || real.step === "sending";

  const loadMine = useCallback(() => {
    if (!signedIn) return;
    void getMyCoins()
      .then(setMine)
      .catch(() => undefined);
  }, [signedIn]);
  useEffect(loadMine, [loadMine]);

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      set("image", await squarePicture(file));
    } catch {
      setError("That picture couldn't be read. Try a PNG or JPG.");
    }
  }

  function ready(): boolean {
    setError("");
    const wrong = Object.keys(problems)[0] as DraftField | undefined;
    setShowProblems(true);
    if (!wrong) return true;
    if (["website", "xUrl", "telegram"].includes(wrong)) setLinks(true);
    window.setTimeout(() => document.getElementById(`coin-${wrong}`)?.focus(), 0);
    return false;
  }

  async function makePaper() {
    if (!ready() || busy) return;
    setBusy(true);
    try {
      const result = await createPaperCoin({ data: draft });
      if (!result.ok) return setError(result.reason);
      setDraft(EMPTY_DRAFT);
      setShowProblems(false);
      loadMine();
      onCreated(result.coin, buyUsd);
    } catch {
      setError("Couldn't make the coin. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function checkReal() {
    if (!ready() || locked) return;
    if (buySol === null) {
      setShowBuyProblem(true);
      document.getElementById("coin-buy")?.focus();
      return;
    }
    if (!agreed) return setError("Tick the box first.");
    setReal({ step: "checking" });
    const stop = (reason: string) => {
      setError(reason);
      setReal({ step: "form" });
    };
    try {
      const launch = await import("@/lib/pump-launch");
      const connected = await launch.launchWallet(wallet ?? undefined);
      if (!connected.ok) return stop(connected.reason);
      const key = JSON.stringify([draft, connected.wallet]);
      if (saved.current?.key !== key) {
        const row = await createLaunch({ data: { ...draft, wallet: connected.wallet } });
        if (!row.ok) return stop(row.reason);
        saved.current = { key, id: row.id, uri: row.uri };
      }
      const { draft: clean } = checkDraft(draft, "real");
      const result = await launch.prepareLaunch({ wallet: connected.wallet, name: clean.name, symbol: clean.symbol, uri: saved.current.uri, buySol });
      if (!result.ok) return stop(result.reason);
      setReal({ step: "review", ready: result });
    } catch {
      stop("Couldn't check the launch. Try again.");
    }
  }

  async function launchReal(plan: PreparedLaunch) {
    const id = saved.current?.id;
    if (!id) return;
    setError("");
    setReal({ step: "sending", ready: plan });
    const note = (signature: string, status: "sent" | "live" | "failed") =>
      void reportLaunch({ data: { id, mint: plan.mint, signature, status } })
        .then(loadMine)
        .catch(() => undefined);
    const { sendLaunch } = await import("@/lib/pump-launch");
    const result = await sendLaunch(plan, (signature) => {
      setReal({ step: "sending", ready: plan, signature });
      note(signature, "sent");
    });
    if (!result.ok) {
      if (result.signature) {
        note(result.signature, "failed");
        saved.current = null;
      }
      setError(result.reason);
      setReal({ step: "form" });
      return;
    }
    if (result.state === "live") note(result.signature, "live");
    saved.current = null;
    setReal({ step: "done", mint: plan.mint, signature: result.signature, live: result.state === "live" });
  }

  async function remove(coin: PaperCoin) {
    setAsking("");
    const result = await removePaperCoin({ data: { id: coin.id } }).catch(() => ({ ok: false as const, reason: "Couldn't take it down. Try again." }));
    if (!result.ok) return void toast(result.reason);
    toast(`${coin.symbol} was taken down`);
    onRemoved(`paper:${coin.id}`);
    loadMine();
  }

  const curve = newCurve(draft.supply);
  const startMc = curvePrice(curve) * draft.supply;
  const first = quoteBuy(curve, buyUsd);
  const describe = (name: DraftField) => (shown(name) ? { "aria-invalid": true, "aria-describedby": `coin-${name}-error` } : {});
  const border = (name: DraftField) => (shown(name) ? "border-down/60" : "border-line");
  const realBlock = mine?.realBlock ?? "";

  return (
    <section aria-labelledby="create-title" className="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-8">
      <div className="mx-auto max-w-5xl px-4 py-5">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 id="create-title" className="font-display text-2xl font-bold tracking-tight">
              Create a coin
            </h2>
            <p className="mt-1 max-w-xl text-sm text-muted">Make a pretend coin and trade it on paper, or launch a real one on pump.fun from your own wallet.</p>
          </div>
          <button type="button" onClick={onClose} className="h-9 shrink-0 rounded-full border border-line px-3.5 text-sm font-medium text-muted hover:bg-raise hover:text-fg">
            Back
          </button>
        </header>

        <div className="mt-4 max-w-md">
          <Segmented
            label="Kind of coin"
            value={kind}
            onChange={(next) => {
              if (locked) return;
              setKind(next);
              setError("");
              setShowProblems(false);
              setReal({ step: "form" });
            }}
            options={[
              { id: "paper", label: "Paper coin", hint: "Free and pretend" },
              { id: "real", label: "Real coin", hint: "On Solana, costs SOL" },
            ]}
          />
        </div>

        {!signedIn ? (
          <div className="mt-5 rounded-2xl border border-line bg-panel p-6 text-center">
            <p className="text-sm text-muted">Sign in to make a coin, so it stays yours on every device.</p>
            <button type="button" onClick={onSignIn} className="mt-3 h-10 rounded-full bg-hot px-5 text-sm font-semibold text-bg">
              Sign in
            </button>
          </div>
        ) : real.step === "done" ? (
          <div className="mt-5 rounded-2xl border border-line bg-panel p-6" role="status">
            <div className="flex items-center gap-3">
              <Coin image={draft.image} symbol={draft.symbol} className="size-12" />
              <div>
                <p className="text-lg font-semibold">{real.live ? `${draft.symbol} is live on pump.fun` : `${draft.symbol} was sent`}</p>
                <p className="text-sm text-muted">{real.live ? "New coins take a minute or two to show up in search and charts." : "Solana hasn't confirmed it yet. Check Solscan before trying again, so you don't launch twice."}</p>
              </div>
            </div>
            <p className="mt-4 break-all rounded-xl bg-raise px-3 py-2 font-mono text-xs">{real.mint}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                { label: "pump.fun", href: `https://pump.fun/coin/${real.mint}` },
                { label: "Solscan", href: `https://solscan.io/tx/${real.signature}` },
              ].map((item) => (
                <a key={item.label} href={item.href} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line px-4 text-sm font-medium hover:bg-raise">
                  {item.label} <ExternalLink aria-hidden className="size-3.5" />
                </a>
              ))}
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(real.mint).then(() => toast("Address copied"), () => undefined)}
                className="h-10 rounded-full border border-line px-4 text-sm font-medium hover:bg-raise"
              >
                Copy address
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft(EMPTY_DRAFT);
                  setAgreed(false);
                  setShowProblems(false);
                  setReal({ step: "form" });
                }}
                className="h-10 rounded-full bg-hot px-4 text-sm font-semibold text-bg"
              >
                Make another
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <form
              className="space-y-4"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                if (kind === "paper") void makePaper();
                else if (real.step === "form") void checkReal();
              }}
            >
              <fieldset disabled={locked} className="space-y-4">
                <legend className="sr-only">Coin details</legend>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    id="coin-image"
                    onClick={() => picker.current?.click()}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      void pick(event.dataTransfer.files[0]);
                    }}
                    aria-label={draft.image ? "Change picture" : "Add a picture"}
                    {...describe("image")}
                    className={cn("grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed bg-raise text-faint hover:border-faint hover:text-fg", border("image"))}
                  >
                    {draft.image ? <img src={draft.image} alt="" className="size-full object-cover" /> : <ImagePlus aria-hidden className="size-6" />}
                  </button>
                  <input
                    ref={picker}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    tabIndex={-1}
                    aria-hidden
                    onChange={(event) => {
                      void pick(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  <div className="text-sm">
                    <p className="font-semibold">Picture{kind === "paper" ? <span className="font-normal text-faint"> (optional)</span> : null}</p>
                    <p className="mt-0.5 text-xs text-muted">PNG, JPG, WebP or GIF. It's cropped to a square, and GIFs become a still.</p>
                    {draft.image ? (
                      <button type="button" onClick={() => set("image", "")} className="mt-1 text-xs font-medium text-muted underline underline-offset-2 hover:text-fg">
                        Remove
                      </button>
                    ) : null}
                    {shown("image") ? (
                      <p id="coin-image-error" className="mt-1 text-xs text-down">
                        {shown("image")}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
                  <Field id="coin-name" label="Name" hint={`${draft.name.length}/${NAME_MAX}`} error={shown("name")}>
                    <input id="coin-name" value={draft.name} maxLength={NAME_MAX} autoComplete="off" placeholder="Moon Frog" onChange={(event) => set("name", event.target.value)} {...describe("name")} className={cn(field, border("name"))} />
                  </Field>
                  <Field id="coin-symbol" label="Ticker" hint={`${draft.symbol.length}/${SYMBOL_MAX}`} error={shown("symbol")}>
                    <input id="coin-symbol" value={draft.symbol} autoComplete="off" autoCapitalize="characters" placeholder="MFROG" onChange={(event) => set("symbol", cleanSymbol(event.target.value))} {...describe("symbol")} className={cn(field, border("symbol"))} />
                  </Field>
                </div>

                <Field id="coin-description" label="Description" hint={`${draft.description.length}/${DESCRIPTION_MAX}`} error={shown("description")}>
                  <textarea
                    id="coin-description"
                    value={draft.description}
                    maxLength={DESCRIPTION_MAX}
                    rows={3}
                    placeholder="What's the joke?"
                    onChange={(event) => set("description", event.target.value)}
                    {...describe("description")}
                    className={cn(field, "h-auto resize-y py-2.5", border("description"))}
                  />
                </Field>

                <div>
                  <button type="button" onClick={() => setLinks((open) => !open)} aria-expanded={links} aria-controls="coin-links" className="text-sm font-medium text-muted underline underline-offset-4 hover:text-fg">
                    {links ? "Hide links" : "Add links (optional)"}
                  </button>
                  <div id="coin-links" hidden={!links} className="mt-3 space-y-3">
                    {(
                      [
                        ["website", "Website", "https://"],
                        ["xUrl", "X", "x.com/yourcoin"],
                        ["telegram", "Telegram", "t.me/yourcoin"],
                      ] as const
                    ).map(([key, label, placeholder]) => (
                      <Field key={key} id={`coin-${key}`} label={label} error={shown(key)}>
                        <input id={`coin-${key}`} value={draft[key]} inputMode="url" autoComplete="off" placeholder={placeholder} onChange={(event) => set(key, event.target.value)} {...describe(key)} className={cn(field, border(key))} />
                      </Field>
                    ))}
                  </div>
                </div>

                {kind === "paper" ? (
                  <>
                    <div>
                      <p className="mb-1.5 text-sm font-semibold">Supply</p>
                      <Segmented label="Supply" value={draft.supply} onChange={(next) => set("supply", next)} options={SUPPLIES.map((id) => ({ id: id as number, label: SUPPLY_LABEL[id] }))} />
                    </div>
                    <div>
                      <p className="mb-1.5 text-sm font-semibold">Your first buy, in paper dollars</p>
                      <Segmented label="Your first buy, in paper dollars" value={buyUsd} onChange={setBuyUsd} options={PAPER_BUYS.map((id) => ({ id, label: id ? `$${id.toLocaleString("en-US")}` : "None" }))} />
                      {buyUsd > paperCash ? <p className="mt-1 text-xs text-down">You have {money(paperCash)} of paper cash.</p> : null}
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <p className="mb-1.5 text-sm font-semibold">Your first buy, in SOL</p>
                      <Segmented
                        label="Your first buy, in SOL"
                        value={buyPick}
                        onChange={(next) => {
                          setBuyPick(next);
                          changeBuy();
                        }}
                        options={[...REAL_BUYS, CUSTOM_BUY].map((id) => ({ id, label: id === CUSTOM_BUY ? "Custom" : id ? `${id} SOL` : "None" }))}
                      />
                      {buyPick === CUSTOM_BUY ? (
                        <div className="mt-2">
                          <div className="relative">
                            <input
                              id="coin-buy"
                              value={buyText}
                              inputMode="decimal"
                              autoComplete="off"
                              maxLength={14}
                              placeholder="0.25"
                              aria-label="First buy amount in SOL"
                              {...(buyProblem ? { "aria-invalid": true, "aria-describedby": "coin-buy-error" } : {})}
                              onChange={(event) => {
                                setBuyText(event.target.value);
                                changeBuy();
                              }}
                              className={cn(field, "pr-14 tabular-nums", buyProblem ? "border-down/60" : "border-line")}
                            />
                            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm text-faint">
                              SOL
                            </span>
                          </div>
                          {buyProblem ? (
                            <p id="coin-buy-error" className="mt-1 text-xs text-down">
                              {buyProblem}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      <p className="mt-1.5 text-xs text-muted">It goes out in the same transaction as the launch, so nobody can buy before you.</p>
                    </div>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-raise/50 p-3 text-xs leading-relaxed text-muted">
                      <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-hot)]" />
                      <span>
                        I'm allowed to use this name and picture, and I won't mislead people about this coin. I know a real launch can't be undone, edited or refunded, and that most memecoins go to zero.
                      </span>
                    </label>
                  </>
                )}
              </fieldset>

              {error ? (
                <p role="alert" className="flex items-start gap-2 rounded-xl bg-down/10 px-3 py-2.5 text-sm text-down">
                  <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}
                </p>
              ) : null}

              {kind === "paper" ? (
                <button type="submit" disabled={busy || buyUsd > paperCash} className="h-12 w-full rounded-xl bg-hot text-[0.9375rem] font-semibold text-bg disabled:opacity-40">
                  {busy ? "Making it…" : "Create paper coin"}
                </button>
              ) : realBlock ? (
                <p className="rounded-xl border border-line bg-raise px-3.5 py-3 text-sm text-muted">{realBlock}</p>
              ) : real.step === "review" || real.step === "sending" ? (
                <div className="rounded-2xl border border-hot/40 bg-panel p-4">
                  <p className="font-semibold">Check it once more</p>
                  <dl className="mt-1 divide-y divide-line/60">
                    <Line label="Coin">
                      {draft.name} ({draft.symbol})
                    </Line>
                    <Line label="First buy">{real.ready.buySol ? `${real.ready.buySol} SOL` : "None"}</Line>
                    <Line label="Leaves your wallet, about">{real.ready.costSol.toFixed(4)} SOL</Line>
                    {real.ready.tokens > 0 ? <Line label="Your first buy gets">{`${compact(real.ready.tokens)} ${draft.symbol} (${(real.ready.tokens / 1e7).toFixed(2)}%)`}</Line> : null}
                    <Line label="From wallet">{shortAddr(real.ready.wallet)}</Line>
                    <Line label="MemeTrack fee">None</Line>
                  </dl>
                  <p className="mt-2 text-xs text-muted">That's from a dry run on Solana just now. It covers network rent, pump.fun's fees and your first buy.</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" disabled={locked} onClick={() => setReal({ step: "form" })} className="h-11 rounded-xl border border-line px-4 text-sm font-medium hover:bg-raise disabled:opacity-40">
                      Edit
                    </button>
                    <button type="button" disabled={locked} onClick={() => real.step === "review" && void launchReal(real.ready)} className="h-11 flex-1 rounded-xl bg-pay text-sm font-semibold text-bg disabled:opacity-60">
                      {real.step === "sending" ? (real.signature ? "Waiting for Solana…" : "Approve in your wallet…") : "Launch for real"}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="submit" disabled={locked} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-hot text-[0.9375rem] font-semibold text-bg disabled:opacity-60">
                  {real.step === "checking" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
                  {real.step === "checking" ? "Doing a dry run…" : wallet ? "Check the launch" : "Connect wallet and check"}
                </button>
              )}
            </form>

            <aside className="space-y-4">
              <div className="rounded-2xl border border-line bg-panel p-4">
                <p className="eyebrow">Preview</p>
                <div className="mt-3 flex items-center gap-3">
                  <Coin image={draft.image} symbol={draft.symbol} className="size-12" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{draft.symbol || "TICKER"}</p>
                    <p className="truncate text-xs text-faint">{draft.name || "Your coin's name"}</p>
                  </div>
                </div>
                {draft.description ? <p className="mt-3 line-clamp-4 text-sm text-muted">{draft.description}</p> : null}
                <dl className="mt-3 divide-y divide-line/60">
                  <Line label="Supply">{kind === "paper" ? SUPPLY_LABEL[draft.supply] : "1B"}</Line>
                  {kind === "paper" ? (
                    <>
                      <Line label="Starts at">{money(startMc)} MC</Line>
                      <Line label="First price">{price(curvePrice(curve))}</Line>
                      {first.ok ? <Line label="Your first buy">{((first.qty / draft.supply) * 100).toFixed(1)}% of supply</Line> : null}
                    </>
                  ) : (
                    <>
                      <Line label="Chain">Solana</Line>
                      <Line label="Venue">pump.fun</Line>
                      <Line label="Creator">{wallet ? shortAddr(wallet) : "Your wallet"}</Line>
                    </>
                  )}
                </dl>
              </div>
              <div className="rounded-2xl border border-line bg-panel p-4 text-sm">
                <p className="font-semibold">How it works</p>
                <ul className="mt-2 space-y-2 text-muted">
                  {(kind === "paper"
                    ? [
                        "Anyone on MemeTrack can find it, chart it and trade it with paper dollars.",
                        `Every buy moves the price up and every sell moves it down. It graduates when ${Math.round(GRADUATE_AT * 100)}% is sold.`,
                        "You start with none. Buy your own coin like everyone else.",
                        "Created coins don't count on the leaderboard or in contests, so nobody can pump their own coin for a prize.",
                      ]
                    : [
                        "MemeTrack builds the launch and your wallet approves it. We never hold your keys or your SOL.",
                        "Expect about 0.02 SOL plus your first buy. You see the exact cost before you approve.",
                        "You're the creator on pump.fun, so its creator fees go to your wallet.",
                      ]
                  ).map((text) => (
                    <li key={text} className="flex gap-2">
                      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-hot" /> {text}
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </div>
        )}

        {mine && (mine.paper.length > 0 || mine.launches.length > 0) ? (
          <section aria-labelledby="mine-title" className="mt-8">
            <h3 id="mine-title" className="font-display text-lg font-bold">
              Your coins
            </h3>
            <ul className="mt-2 divide-y divide-line/60 rounded-2xl border border-line bg-panel">
              {mine.launches.map((row) => (
                <li key={row.id} className="flex items-center gap-3 px-3 py-2.5">
                  <Coin image={`/api/ci/${row.id}`} symbol={row.symbol} className="size-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{row.symbol}</span>
                    <span className="block truncate text-xs text-faint">
                      Real · {row.status === "live" ? "live" : row.status === "failed" ? "didn't launch" : "sent, check Solscan"} · {ago(row.at)}
                    </span>
                  </span>
                  {row.signature ? (
                    <a href={`https://solscan.io/tx/${row.signature}`} target="_blank" rel="noreferrer" className="text-xs font-medium text-muted hover:text-fg">
                      Solscan
                    </a>
                  ) : null}
                  {row.status === "live" ? (
                    <a href={`https://pump.fun/coin/${row.mint}`} target="_blank" rel="noreferrer" className="text-xs font-medium text-muted hover:text-fg">
                      pump.fun
                    </a>
                  ) : null}
                </li>
              ))}
              {mine.paper.map((coin) => {
                const token = paperToken(coin);
                return (
                  <li key={coin.id} className="flex items-center gap-3 px-3 py-2.5">
                    <Coin image={token.image} symbol={coin.symbol} className="size-9" />
                    <button type="button" onClick={() => onOpen(token)} className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-sm font-semibold">{coin.symbol}</span>
                      <span className="block truncate text-xs text-faint">
                        Paper · {money(token.marketCap)} MC · {money(token.volume)} traded today
                      </span>
                    </button>
                    {asking === coin.id ? (
                      <span className="flex gap-1.5">
                        <button type="button" onClick={() => void remove(coin)} className="h-8 rounded-full bg-down px-3 text-xs font-semibold text-bg">
                          Take down
                        </button>
                        <button type="button" onClick={() => setAsking("")} className="h-8 rounded-full border border-line px-3 text-xs font-medium">
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button type="button" onClick={() => setAsking(coin.id)} aria-label={`Take down ${coin.symbol}`} className="tap grid size-8 place-items-center rounded-full text-faint hover:bg-raise hover:text-fg">
                        <Trash2 aria-hidden className="size-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {mine.paper.length ? <p className="mt-2 text-xs text-faint">You can take a paper coin down while nobody else holds it.</p> : null}
          </section>
        ) : null}

        {kind === "paper" && fresh.length > 0 ? (
          <section aria-labelledby="fresh-title" className="mt-8">
            <h3 id="fresh-title" className="font-display text-lg font-bold">
              Made on MemeTrack
            </h3>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {fresh.map((token) => (
                <button key={token.id} type="button" onClick={() => onOpen(token)} className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-3 py-2.5 text-left hover:bg-raise">
                  <Coin image={token.image} symbol={token.symbol} className="size-9" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{token.symbol}</span>
                    <span className="block truncate text-xs text-faint">{token.name}</span>
                  </span>
                  <span className="text-right text-xs tabular-nums">
                    <span className="block font-semibold">{money(token.marketCap)}</span>
                    <span className="block text-faint">{token.created ? ago(token.created) : ""}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </section>
  );
}
