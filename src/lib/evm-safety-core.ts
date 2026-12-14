import type { RugReport } from "@/lib/market";

/**
 * Safety on the EVM chains (Ethereum, Base, BNB, Arbitrum, Avalanche): GoPlus token security, turned into the same report shape RugCheck
 * gives Solana coins, so `scoreRug` (src/lib/safety.ts) grades every chain the same way.
 * Pure, so it is tested without the network.
 *
 * GoPlus flags are "1" / "0" strings; a missing key means unknown. Taxes and percents are
 * fractions ("0.05" = 5%).
 */

type Holder = { address?: string; percent?: string; is_contract?: number | string; is_locked?: number | string; tag?: string };

export type GoPlusToken = {
  token_symbol?: string;
  is_open_source?: string;
  is_proxy?: string;
  is_mintable?: string;
  owner_address?: string;
  can_take_back_ownership?: string;
  owner_change_balance?: string;
  hidden_owner?: string;
  selfdestruct?: string;
  is_honeypot?: string;
  cannot_buy?: string;
  cannot_sell_all?: string;
  buy_tax?: string;
  sell_tax?: string;
  slippage_modifiable?: string;
  transfer_pausable?: string;
  is_blacklisted?: string;
  trading_cooldown?: string;
  honeypot_with_same_creator?: string;
  holder_count?: string;
  holders?: Holder[];
  lp_holders?: Holder[];
  creator_address?: string;
  creator_percent?: string;
};

export type GoPlusResponse = { code?: number; message?: string; result?: Record<string, GoPlusToken | null> | null };

const yes = (value: unknown) => value === "1" || value === 1;
const known = (value: unknown) => value === "0" || value === "1" || value === 0 || value === 1;

function frac(value: unknown): number | null {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Renounced = no owner, or the zero / dead address. */
export function ownerRenounced(owner: string | undefined): boolean {
  if (!owner) return true;
  const low = owner.toLowerCase();
  return /^0x0{40}$/.test(low) || low === "0x000000000000000000000000000000000000dead";
}

function taxText(value: number) {
  const pct = value * 100;
  return pct >= 10 ? `${pct.toFixed(0)}%` : `${pct.toFixed(1)}%`;
}

/** The GoPlus row for an address (keys are lower-case), or null. */
export function pickGoPlus(body: GoPlusResponse, address: string): GoPlusToken | null {
  const result = body.result ?? {};
  return result[address.toLowerCase()] ?? result[address] ?? Object.values(result).find(Boolean) ?? null;
}

export function fromGoPlus(row: GoPlusToken | null): RugReport {
  if (!row || Object.keys(row).length === 0) {
    return { label: "Unknown", score: null, locked: null, holders: [], totalHolders: null, risks: [], mintOn: null, freezeOn: null };
  }
  const dangers: string[] = [];
  const warnings: string[] = [];
  const renounced = ownerRenounced(row.owner_address);

  const honeypot = yes(row.is_honeypot) || yes(row.cannot_sell_all);
  if (yes(row.is_honeypot)) dangers.push("Honeypot: sells fail");
  else if (yes(row.cannot_sell_all)) dangers.push("Can't sell the whole bag");
  if (yes(row.cannot_buy)) dangers.push("Buys are blocked");

  const buyTax = frac(row.buy_tax);
  const sellTax = frac(row.sell_tax);
  if (sellTax != null && sellTax >= 0.1) dangers.push(`Sell tax ${taxText(sellTax)}`);
  else if (sellTax != null && sellTax >= 0.03) warnings.push(`Sell tax ${taxText(sellTax)}`);
  if (buyTax != null && buyTax >= 0.1) dangers.push(`Buy tax ${taxText(buyTax)}`);
  else if (buyTax != null && buyTax >= 0.03) warnings.push(`Buy tax ${taxText(buyTax)}`);

  // Owner powers only matter while someone still owns the contract.
  if (!renounced && yes(row.slippage_modifiable)) dangers.push("Owner can change the tax");
  if (yes(row.owner_change_balance)) dangers.push("Owner can change balances");
  if (yes(row.hidden_owner)) dangers.push("Hidden owner");
  if (yes(row.can_take_back_ownership)) dangers.push("Ownership can be taken back");
  if (yes(row.selfdestruct)) dangers.push("Contract can self-destruct");
  if (row.is_open_source === "0") dangers.push("Contract code not verified");
  if (yes(row.is_proxy)) warnings.push("Proxy contract: code can change");
  if (yes(row.trading_cooldown)) warnings.push("Trading cooldown");
  if (yes(row.honeypot_with_same_creator)) dangers.push("Creator made a honeypot before");

  const mintOn = known(row.is_mintable) ? yes(row.is_mintable) && !renounced : null;
  // EVM "freeze": a live owner who can pause transfers or blacklist wallets.
  const pause = yes(row.transfer_pausable);
  const blacklist = yes(row.is_blacklisted);
  const freezeOn = known(row.transfer_pausable) || known(row.is_blacklisted) ? (pause || blacklist) && !renounced : null;
  if (freezeOn) warnings.push(pause ? "Owner can pause trading" : "Owner can blacklist wallets");

  // LP: share of the pool tokens that are locked or burned.
  const lp = row.lp_holders ?? [];
  let locked: number | null = null;
  if (lp.length > 0) {
    let sum = 0;
    for (const holder of lp) {
      const pct = frac(holder.percent) ?? 0;
      const burned = ownerRenounced(holder.address) && holder.address != null;
      if (yes(holder.is_locked) || burned) sum += pct;
    }
    locked = Math.min(100, Math.max(0, sum * 100));
  }

  const top = (row.holders ?? []).filter((holder) => holder.address && frac(holder.percent) != null);
  const holders = top.slice(0, 8).map((holder) => ({ address: holder.address as string, pct: (frac(holder.percent) as number) * 100 }));
  // Pools, lockers, burn addresses and other contracts are not people.
  const wallets = top
    .filter((holder) => !yes(holder.is_contract) && !yes(holder.is_locked) && !ownerRenounced(holder.address))
    .slice(0, 10)
    .map((holder) => ({ address: holder.address as string, pct: (frac(holder.percent) as number) * 100, insider: false }));

  const creator = row.creator_address || null;
  const creatorPct = frac(row.creator_percent);
  const totalHolders = frac(row.holder_count);

  let label: RugReport["label"] = "Good";
  if (honeypot || dangers.length >= 3 || (sellTax ?? 0) >= 0.3) label = "Bad";
  else if (dangers.length >= 1 || freezeOn || mintOn) label = "Risky";

  return {
    label,
    score: null,
    locked,
    holders,
    totalHolders: totalHolders != null ? Math.round(totalHolders) : null,
    risks: [...dangers, ...warnings].slice(0, 4),
    mintOn,
    freezeOn,
    normalised: null,
    dangers,
    warnings,
    wallets,
    insiders: null,
    creator,
    devPct: creatorPct != null ? Math.min(100, Math.max(0, creatorPct * 100)) : null,
    devLaunches: null,
    rugged: false,
    tax: { buy: buyTax != null ? buyTax * 100 : null, sell: sellTax != null ? sellTax * 100 : null },
    honeypot,
  };
}
