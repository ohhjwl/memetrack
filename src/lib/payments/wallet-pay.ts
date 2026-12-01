import { USDC_MINT } from "./shared";

/**
 * Browser side of a SOL / USDC plan payment: builds one transfer to the
 * MemeTrack wallet with the checkout's reference key attached, and asks the
 * user's wallet (Phantom, Solflare, Backpack) to sign and send it. The server
 * then finds the transfer by that reference and checks the amount itself, so
 * nothing here is trusted for the grant.
 */

const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

type Injected = {
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signTransaction?: (tx: unknown) => Promise<{ serialize: () => Uint8Array }>;
  signAndSendTransaction?: (tx: unknown) => Promise<{ signature: string }>;
};

function injected(): Injected | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { phantom?: { solana?: Injected }; solana?: Injected; solflare?: Injected; backpack?: Injected };
  return w.phantom?.solana ?? w.solana ?? w.solflare ?? w.backpack ?? null;
}

export function hasBrowserWallet() {
  return Boolean(injected()?.connect);
}

export type PayRequest = { currency: "sol" | "usdc"; amountRaw: string; recipient: string; reference: string };

export async function payFromWallet(req: PayRequest): Promise<{ ok: true; signature: string } | { ok: false; reason: string }> {
  const wallet = injected();
  if (!wallet?.connect) return { ok: false, reason: "No Solana wallet found in this browser. Install Phantom, Solflare or Backpack, or send the payment manually." };
  const web3 = await import("@solana/web3.js");
  const { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction } = web3;
  let payer: InstanceType<typeof PublicKey>;
  try {
    payer = new PublicKey((await wallet.connect()).publicKey.toString());
  } catch {
    return { ok: false, reason: "Wallet connection was cancelled." };
  }
  const connection = new Connection(RPCS[0], "confirmed");
  const recipient = new PublicKey(req.recipient);
  const reference = new PublicKey(req.reference);
  const amount = BigInt(req.amountRaw);
  const tx = new Transaction();
  if (req.currency === "sol") {
    const ix = SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: amount });
    ix.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
    tx.add(ix);
  } else {
    const mint = new PublicKey(USDC_MINT);
    const token = new PublicKey(TOKEN_PROGRAM);
    const ataProgram = new PublicKey(ATA_PROGRAM);
    const ata = async (owner: InstanceType<typeof PublicKey>) =>
      (await PublicKey.findProgramAddress([owner.toBytes(), token.toBytes(), mint.toBytes()], ataProgram))[0];
    const from = await ata(payer);
    const to = await ata(recipient);
    // Create the receiving USDC account if it doesn't exist yet (no-op when it does).
    tx.add(
      new TransactionInstruction({
        programId: ataProgram,
        keys: [
          { pubkey: payer, isSigner: true, isWritable: true },
          { pubkey: to, isSigner: false, isWritable: true },
          { pubkey: recipient, isSigner: false, isWritable: false },
          { pubkey: mint, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          { pubkey: token, isSigner: false, isWritable: false },
        ],
        data: Uint8Array.from([1]) as never,
      }),
    );
    const data = new Uint8Array(10);
    data[0] = 12; // TransferChecked
    new DataView(data.buffer).setBigUint64(1, amount, true);
    data[9] = 6; // USDC decimals
    tx.add(
      new TransactionInstruction({
        programId: token,
        keys: [
          { pubkey: from, isSigner: false, isWritable: true },
          { pubkey: mint, isSigner: false, isWritable: false },
          { pubkey: to, isSigner: false, isWritable: true },
          { pubkey: payer, isSigner: true, isWritable: false },
          { pubkey: reference, isSigner: false, isWritable: false },
        ],
        data: data as never,
      }),
    );
  }
  try {
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.feePayer = payer;
  } catch {
    return { ok: false, reason: "The Solana network did not answer. Try again in a moment." };
  }
  try {
    if (wallet.signAndSendTransaction) {
      const sent = await wallet.signAndSendTransaction(tx);
      return { ok: true, signature: sent.signature };
    }
    if (!wallet.signTransaction) return { ok: false, reason: "This wallet cannot sign here." };
    const signed = await wallet.signTransaction(tx);
    const signature = await connection.sendRawTransaction(signed.serialize());
    return { ok: true, signature };
  } catch {
    return { ok: false, reason: "The payment was cancelled or the wallet could not send it." };
  }
}

/** Solana Pay link for paying from a phone wallet (QR or tap-to-open). */
export function solanaPayUrl(req: PayRequest & { label?: string }) {
  const amount = req.currency === "usdc" ? Number(req.amountRaw) / 1e6 : Number(req.amountRaw) / 1e9;
  const params = new URLSearchParams({ amount: String(amount), reference: req.reference, label: req.label ?? "MemeTrack" });
  if (req.currency === "usdc") params.set("spl-token", USDC_MINT);
  return `solana:${req.recipient}?${params.toString()}`;
}
