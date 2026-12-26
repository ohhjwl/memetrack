import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { connectedSigner, currentPriority, toBase64, watchSignature } from "@/lib/jupiter";
import { LAMPORTS, launchTransaction, MAX_TX_BYTES, parsePumpGlobal, planLaunch, pumpGlobalAddress, type LaunchPlan, type PumpGlobal } from "@/lib/pump-create-core";
import { rpc, sendSigned } from "@/lib/solana-rpc";
import { errorText, walletProblem } from "@/lib/swap-core";

/**
 * Launching a real coin from the browser. The user's wallet pays and approves; nothing here or on
 * the server can. The coin's own key is made in this tab, signs its own creation once, and is
 * forgotten: after that it controls nothing. Loaded only when someone prepares a launch.
 */

export type PreparedLaunch = {
  wallet: string;
  mint: string;
  /** SOL leaving the wallet, from a dry run on the live network. */
  costSol: number;
  buySol: number;
  /** Coins the first buy gets. */
  tokens: number;
  plan: LaunchPlan;
  mintKey: Keypair;
};

type Fail = { ok: false; reason: string };
export type LaunchOutcome = { ok: true; signature: string; state: "live" | "sent" } | (Fail & { signature?: string });

const say = (err: unknown) => {
  const text = err instanceof Error ? err.message : "";
  return text ? text.slice(0, 160) : "The Solana network didn't answer. Try again.";
};

async function accountBytes(address: string): Promise<Uint8Array | null> {
  const data = await rpc<{ result?: { value?: { data?: [string, string] } | null } }>("getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  const raw = data.result?.value?.data?.[0];
  return raw ? Uint8Array.from(atob(raw), (ch) => ch.charCodeAt(0)) : null;
}

async function latestBlockhash() {
  const data = await rpc<{ result?: { value?: { blockhash?: string; lastValidBlockHeight?: number } } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const value = data.result?.value;
  if (!value?.blockhash) throw new Error("Solana gave no recent blockhash. Try again.");
  return { blockhash: value.blockhash, height: value.lastValidBlockHeight ?? null };
}

/** Connect the wallet the coin will belong to. */
export async function launchWallet(expected?: string): Promise<{ ok: true; wallet: string } | Fail> {
  const signer = await connectedSigner(expected);
  return "error" in signer ? { ok: false, reason: signer.error } : { ok: true, wallet: signer.pubkey };
}

/** Build the launch and dry-run it on the live network. Nothing is signed or sent. */
export async function prepareLaunch(input: { wallet: string; name: string; symbol: string; uri: string; buySol: number }): Promise<({ ok: true } & PreparedLaunch) | Fail> {
  try {
    const bytes = await accountBytes(await pumpGlobalAddress());
    const global: PumpGlobal | null = bytes && parsePumpGlobal(bytes);
    if (!global) return { ok: false, reason: "pump.fun changed how launches work, so MemeTrack stopped here. Nothing was sent." };
    if (!global.createEnabled) return { ok: false, reason: "pump.fun has new coins switched off right now. Try again later." };
    const mintKey = await Keypair.generate();
    const mint = mintKey.publicKey.toBase58();
    const plan = await planLaunch({ mint, user: input.wallet, name: input.name, symbol: input.symbol, uri: input.uri, buySol: input.buySol, priority: currentPriority(), global });
    const { blockhash } = await latestBlockhash();
    const tx = launchTransaction(plan, input.wallet, blockhash);
    if (!tx) return { ok: false, reason: "This name is too long to launch with a first buy in one go. Shorten the name or ticker, or set the first buy to None." };
    const balance = (await rpc<{ result?: { value?: number } }>("getBalance", [input.wallet, { commitment: "confirmed" }])).result?.value ?? 0;
    const sim = await rpc<{ result?: { value?: { err?: unknown; logs?: string[] | null; accounts?: ({ lamports?: number } | null)[] | null } } }>("simulateTransaction", [
      toBase64(tx.serialize()),
      { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", accounts: { encoding: "base64", addresses: [input.wallet] } },
    ]);
    const value = sim.result?.value;
    if (!value) return { ok: false, reason: "The dry run got no answer. Try again." };
    if (value.err) {
      const logs = (value.logs ?? []).join(" ");
      const broke = balance < (input.buySol + 0.03) * LAMPORTS || /insufficient|AccountNotFound/i.test(`${logs} ${JSON.stringify(value.err)}`);
      return {
        ok: false,
        reason: broke
          ? `This wallet has ${(balance / LAMPORTS).toFixed(3)} SOL, which isn't enough. A launch needs about 0.03 SOL plus your first buy.`
          : "The dry run failed, so nothing was sent. Try again, or launch without a first buy.",
      };
    }
    const after = value.accounts?.[0]?.lamports;
    if (typeof after !== "number") return { ok: false, reason: "The dry run didn't say what this costs, so MemeTrack stopped. Try again." };
    return { ok: true, wallet: input.wallet, mint, costSol: (balance - after) / LAMPORTS, buySol: input.buySol, tokens: Number(plan.tokens) / 1e6, plan, mintKey };
  } catch (err) {
    return { ok: false, reason: say(err) };
  }
}

/** Ask the wallet to approve, add the coin's own signature, send, and wait for Solana. */
export async function sendLaunch(ready: PreparedLaunch, onSent: (signature: string) => void): Promise<LaunchOutcome> {
  const signer = await connectedSigner(ready.wallet);
  if ("error" in signer) return { ok: false, reason: signer.error };
  let tx: VersionedTransaction | null;
  let height: number | null;
  try {
    const latest = await latestBlockhash();
    height = latest.height;
    tx = launchTransaction(ready.plan, ready.wallet, latest.blockhash);
  } catch (err) {
    return { ok: false, reason: `${say(err)} Your wallet wasn't asked, and nothing was spent.` };
  }
  if (!tx) return { ok: false, reason: "The launch didn't fit in one transaction." };
  // The wallet signs first (what Phantom asks for with more than one signer), then the coin's key.
  let signed: Uint8Array;
  try {
    signed = (await signer.injected.signTransaction(tx)).serialize();
  } catch (err) {
    console.warn("[memetrack] launch: the wallet didn't sign:", errorText(err));
    return { ok: false, reason: walletProblem(err) };
  }
  let bytes: Uint8Array;
  try {
    const full = VersionedTransaction.deserialize(signed);
    await full.sign([ready.mintKey]);
    bytes = full.serialize();
    if (bytes.length > MAX_TX_BYTES) throw new Error(`${bytes.length} bytes after the wallet signed`);
  } catch (err) {
    console.warn("[memetrack] launch: couldn't finish the signed launch:", errorText(err));
    return { ok: false, reason: `Your wallet approved, but MemeTrack couldn't finish the transaction. Nothing was sent or spent. (${errorText(err).slice(0, 120)}, wallet sent back ${signed.length} bytes)` };
  }
  let signature: string;
  try {
    signature = await sendSigned(bytes);
  } catch (err) {
    const text = err instanceof Error ? err.message : "";
    if (/simulation failed|custom program error|insufficient|blockhash not found/i.test(text)) return { ok: false, reason: "Solana turned the launch down before it was sent. Nothing was spent. Check the launch again." };
    return { ok: false, reason: "The network didn't answer, so the launch may or may not have gone out. Check your wallet's activity before you try again." };
  }
  onSent(signature);
  const outcome = await watchSignature(signature, { lastValidBlockHeight: height });
  if (outcome.state === "confirmed") return { ok: true, signature, state: "live" };
  if (outcome.state === "unknown") return { ok: true, signature, state: "sent" };
  return { ok: false, signature, reason: outcome.state === "expired" ? "Solana was busy and the launch expired. No coin was made." : "Solana rejected the launch. No coin was made; only the network fee was spent." };
}
