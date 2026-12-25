/**
 * Building a pump.fun launch: the create_v2 instruction plus an optional first buy, in one
 * transaction the user's wallet signs. Written by hand because pump.fun's own SDK pulls in about a
 * megabyte; pump-create-core.test.ts checks every byte and account against what that SDK
 * (@pump-fun/pump-sdk 4.3.2) produced. Loaded only when someone launches (pump-launch.ts).
 */
import { ComputeBudgetProgram, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { ATA_PROGRAM, SYSTEM_PROGRAM, TOKEN_2022_PROGRAM } from "./solana-programs.ts";
import type { PrioritySetting } from "./swap-core";

export const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const MAYHEM_PROGRAM = "MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e";
const FEE_PROGRAM = "pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ";

const CREATE_V2 = [214, 144, 76, 236, 95, 139, 49, 180];
const BUY = [102, 6, 61, 18, 1, 218, 235, 234];
const GLOBAL_ACCOUNT = [167, 232, 232, 177, 200, 108, 114, 127];

/** Solana refuses anything bigger. */
export const MAX_TX_BYTES = 1232;
export const LAMPORTS = 1_000_000_000;
/** Kept low on purpose: this is a first buy on your own coin. */
export const MAX_FIRST_BUY_SOL = 20;
const COMPUTE_UNITS = 500_000;

const enc = new TextEncoder();
const key = (address: string) => new PublicKey(address);
const u64 = (value: bigint) => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, true);
  return out;
};
const text = (value: string) => {
  const bytes = enc.encode(value);
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  return out;
};
const join = (...parts: ArrayLike<number>[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

async function pda(program: string, seeds: (string | PublicKey)[]): Promise<PublicKey> {
  const [address] = await PublicKey.findProgramAddress(
    seeds.map((seed) => (typeof seed === "string" ? enc.encode(seed) : seed.toBytes())),
    key(program),
  );
  return address;
}
const ata = (owner: PublicKey, mint: PublicKey) => pda(ATA_PROGRAM, [owner, key(TOKEN_2022_PROGRAM), mint]);
export const pumpGlobalAddress = async () => (await pda(PUMP_PROGRAM, ["global"])).toBase58();

/* ---------- pump.fun's settings account ---------- */

export type PumpGlobal = {
  virtualTokens: bigint;
  virtualSol: bigint;
  realTokens: bigint;
  /** Protocol + creator fee, in basis points. */
  feeBps: number;
  createEnabled: boolean;
  feeRecipient: string;
  buybackRecipient: string;
};

/** Reads pump.fun's live settings. Null when the account doesn't look the way this code expects. */
export function parsePumpGlobal(bytes: Uint8Array): PumpGlobal | null {
  // Everything up to and including the buyback wallets.
  if (bytes.length < 1005 || GLOBAL_ACCOUNT.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  const skip = (size: number) => void (at += size);
  const num = () => {
    const value = view.getBigUint64(at, true);
    at += 8;
    return value;
  };
  const flag = () => bytes[at++] === 1;
  const wallet = () => {
    const value = new PublicKey(bytes.slice(at, at + 32)).toBase58();
    at += 32;
    return value;
  };
  const real = (address: string) => address !== SYSTEM_PROGRAM;
  if (!flag()) return null;
  skip(32); // authority
  const recipients = [wallet()];
  const virtualTokens = num();
  const virtualSol = num();
  const realTokens = num();
  skip(8); // total supply
  const protocolFee = num();
  skip(32 + 1 + 8); // withdraw authority, migrate switch, migration fee
  const creatorFee = num();
  for (let i = 0; i < 7; i += 1) recipients.push(wallet());
  skip(64); // creator authorities
  const createEnabled = flag();
  skip(32 + 32 + 1 + 7 * 32 + 1); // whitelist, mayhem wallets and switch, cashback switch
  const buyback = Array.from({ length: 8 }, wallet);
  const feeRecipient = recipients.find(real);
  const buybackRecipient = buyback.find(real);
  if (!feeRecipient || !buybackRecipient || !(virtualTokens > 0n) || !(virtualSol > 0n)) return null;
  return { virtualTokens, virtualSol, realTokens, feeBps: Number(protocolFee + creatorFee), createEnabled, feeRecipient, buybackRecipient };
}

/**
 * Coins (raw, 6 decimals) a first buy of `lamports` gets. The transaction buys exactly this many
 * and can never spend more than `lamports`, so a little is held back for fees.
 */
export function firstBuyTokens(global: PumpGlobal, lamports: bigint): bigint {
  if (lamports <= 0n) return 0n;
  const net = (lamports * BigInt(10_000 - global.feeBps - 75)) / 10_000n;
  const out = (global.virtualTokens * net) / (global.virtualSol + net);
  return out < global.realTokens ? out : global.realTokens;
}

/* ---------- instructions ---------- */

type Meta = [address: PublicKey, signer: boolean, writable: boolean];
const metas = (list: Meta[]) => list.map(([pubkey, isSigner, isWritable]) => ({ pubkey, isSigner, isWritable }));

export async function createCoinIx(input: { mint: string; user: string; name: string; symbol: string; uri: string }): Promise<TransactionInstruction> {
  const mint = key(input.mint);
  const user = key(input.user);
  const curve = await pda(PUMP_PROGRAM, ["bonding-curve", mint]);
  const solVault = await pda(MAYHEM_PROGRAM, ["sol-vault"]);
  return new TransactionInstruction({
    programId: key(PUMP_PROGRAM),
    keys: metas([
      [mint, true, true],
      [await pda(PUMP_PROGRAM, ["mint-authority"]), false, false],
      [curve, false, true],
      [await ata(curve, mint), false, true],
      [await pda(PUMP_PROGRAM, ["global"]), false, false],
      [user, true, true],
      [key(SYSTEM_PROGRAM), false, false],
      [key(TOKEN_2022_PROGRAM), false, false],
      [key(ATA_PROGRAM), false, false],
      [key(MAYHEM_PROGRAM), false, true],
      [await pda(MAYHEM_PROGRAM, ["global-params"]), false, false],
      [solVault, false, true],
      [await pda(MAYHEM_PROGRAM, ["mayhem-state", mint]), false, true],
      [await ata(solVault, mint), false, true],
      [await pda(PUMP_PROGRAM, ["__event_authority"]), false, false],
      [key(PUMP_PROGRAM), false, false],
    ]),
    // The user is the creator, so pump.fun's creator fees go to them. Then: no mayhem mode, no
    // cashback, default creator fee, no holder rewards.
    data: join(CREATE_V2, text(input.name), text(input.symbol), text(input.uri), user.toBytes(), [0, 0], u64(0n), [0]) as never,
  });
}

export async function openTokenAccountIx(input: { mint: string; user: string }): Promise<TransactionInstruction> {
  const mint = key(input.mint);
  const user = key(input.user);
  return new TransactionInstruction({
    programId: key(ATA_PROGRAM),
    keys: metas([
      [user, true, true],
      [await ata(user, mint), false, true],
      [user, false, false],
      [mint, false, false],
      [key(SYSTEM_PROGRAM), false, false],
      [key(TOKEN_2022_PROGRAM), false, false],
    ]),
    data: Uint8Array.of(1) as never, // CreateIdempotent
  });
}

export async function firstBuyIx(input: { mint: string; user: string; feeRecipient: string; buybackRecipient: string; tokens: bigint; maxLamports: bigint }): Promise<TransactionInstruction> {
  const mint = key(input.mint);
  const user = key(input.user);
  const curve = await pda(PUMP_PROGRAM, ["bonding-curve", mint]);
  return new TransactionInstruction({
    programId: key(PUMP_PROGRAM),
    keys: metas([
      [await pda(PUMP_PROGRAM, ["global"]), false, false],
      [key(input.feeRecipient), false, true],
      [mint, false, false],
      [curve, false, true],
      [await ata(curve, mint), false, true],
      [await ata(user, mint), false, true],
      [user, true, true],
      [key(SYSTEM_PROGRAM), false, false],
      [key(TOKEN_2022_PROGRAM), false, false],
      [await pda(PUMP_PROGRAM, ["creator-vault", user]), false, true],
      [await pda(PUMP_PROGRAM, ["__event_authority"]), false, false],
      [key(PUMP_PROGRAM), false, false],
      [await pda(PUMP_PROGRAM, ["global_volume_accumulator"]), false, false],
      [await pda(PUMP_PROGRAM, ["user_volume_accumulator", user]), false, true],
      [await pda(FEE_PROGRAM, ["fee_config", key(PUMP_PROGRAM)]), false, false],
      [key(FEE_PROGRAM), false, false],
      [await pda(PUMP_PROGRAM, ["bonding-curve-v2", mint]), false, false],
      [key(input.buybackRecipient), false, true],
    ]),
    // Count towards pump.fun volume rewards; all or nothing.
    data: join(BUY, u64(input.tokens), u64(input.maxLamports), [1, 0]) as never,
  });
}

/* ---------- the transaction ---------- */

/** What the priority setting pays on a launch, in lamports. Same choices as swaps. */
export function launchPriorityLamports(setting: PrioritySetting): number {
  if (typeof setting === "number") return setting;
  return { off: 0, auto: 200_000, fast: 1_000_000, turbo: 5_000_000 }[setting];
}

export type LaunchInput = {
  mint: string;
  user: string;
  name: string;
  symbol: string;
  uri: string;
  /** SOL for the maker's first buy, 0 for none. */
  buySol: number;
  priority: PrioritySetting;
  global: PumpGlobal;
};

export type LaunchPlan = { instructions: TransactionInstruction[]; tokens: bigint; priorityLamports: number };

export async function planLaunch(input: LaunchInput): Promise<LaunchPlan> {
  const priorityLamports = launchPriorityLamports(input.priority);
  const instructions = [ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS })];
  if (priorityLamports > 0)
    instructions.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: Math.floor((priorityLamports * 1_000_000) / COMPUTE_UNITS) }));
  instructions.push(await createCoinIx(input));
  const lamports = BigInt(Math.round(input.buySol * LAMPORTS));
  const tokens = firstBuyTokens(input.global, lamports);
  if (tokens > 0n) {
    instructions.push(await openTokenAccountIx(input));
    instructions.push(await firstBuyIx({ ...input, feeRecipient: input.global.feeRecipient, buybackRecipient: input.global.buybackRecipient, tokens, maxLamports: lamports }));
  }
  return { instructions, tokens, priorityLamports };
}

/** Compiles the plan. Null when it won't fit in one Solana transaction (a long name with a first buy). */
export function launchTransaction(plan: LaunchPlan, user: string, blockhash: string): VersionedTransaction | null {
  try {
    const message = new TransactionMessage({ payerKey: key(user), recentBlockhash: blockhash as never, instructions: plan.instructions }).compileToV0Message();
    const tx = new VersionedTransaction(message);
    return tx.serialize().length <= MAX_TX_BYTES ? tx : null;
  } catch {
    return null;
  }
}
