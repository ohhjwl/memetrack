/**
 * Rules for the wallets a member saves on the site. Shared by the browser and the
 * server, and free of imports so it runs under `node --test`.
 *
 * Only public addresses are ever accepted. Anything that looks like a private key or
 * a seed phrase is refused with a warning, and is never sent to the server.
 */

export const MAX_WALLETS = 8;
export const LABEL_MAX = 24;

export type WalletSource = "connect" | "paste";
export type SavedWallet = { address: string; label: string; source: WalletSource };

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]+$/;

/** Number of bytes a base58 string decodes to, or -1 if it is not base58. */
export function base58Length(text: string): number {
  if (!text || !BASE58.test(text)) return -1;
  const bytes: number[] = [0];
  for (const char of text) {
    let carry = ALPHABET.indexOf(char);
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  let zeros = 0;
  while (zeros < text.length && text[zeros] === "1") zeros++;
  // A lone "1" decodes to one zero byte, not two.
  const body = bytes.length === 1 && bytes[0] === 0 ? 0 : bytes.length;
  return zeros + body;
}

export type AddressCheck =
  | { ok: true; address: string }
  | { ok: false; reason: string; secret: boolean };

const SECRET_WARNING =
  "That looks like a private key or seed phrase. Never paste it into any website. Paste the wallet's public address instead.";

/** Checks a pasted value is a public Solana address. Flags private keys and seed phrases. */
export function checkAddress(input: unknown): AddressCheck {
  const raw = typeof input === "string" ? input : "";
  const text = raw.trim();
  if (!text) return { ok: false, reason: "Paste a Solana address.", secret: false };
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length >= 12 && words.every((word) => /^[a-z]+$/i.test(word)))
    return { ok: false, reason: SECRET_WARNING, secret: true };
  // A JSON byte array is how Solana CLI keypair files store a private key.
  if (/^\[\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]$/.test(text))
    return { ok: false, reason: SECRET_WARNING, secret: true };
  if (/\s/.test(text)) return { ok: false, reason: "An address has no spaces in it.", secret: false };
  const size = base58Length(text);
  if (size === 64) return { ok: false, reason: SECRET_WARNING, secret: true };
  if (size !== 32 || text.length < 32 || text.length > 44)
    return { ok: false, reason: "That is not a Solana address.", secret: false };
  return { ok: true, address: text };
}

export function cleanLabel(input: unknown, fallback = "Wallet"): string {
  const raw = typeof input === "string" ? input : "";
  // Drop control characters, then squeeze whitespace.
  const printable = [...raw].filter((char) => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127).join("");
  const text = printable.replace(/\s+/g, " ").trim();
  return text.slice(0, LABEL_MAX) || fallback;
}

export function cleanSource(input: unknown): WalletSource {
  return input === "connect" ? "connect" : "paste";
}

/** Turns untrusted input (localStorage or a request body) into a clean, de-duplicated list. */
export function cleanWalletList(input: unknown, max = MAX_WALLETS): SavedWallet[] {
  if (!Array.isArray(input)) return [];
  const out: SavedWallet[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const row = item as { address?: unknown; label?: unknown; source?: unknown };
    const check = checkAddress(row.address);
    if (!check.ok || out.some((wallet) => wallet.address === check.address)) continue;
    out.push({ address: check.address, label: cleanLabel(row.label), source: cleanSource(row.source) });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * First sign-in on a device: keep everything already on the account, then add this
 * device's wallets that the account does not have yet, up to the limit.
 */
export function mergeWallets(account: SavedWallet[], device: SavedWallet[], max = MAX_WALLETS): SavedWallet[] {
  const out = [...account].slice(0, max);
  for (const wallet of device) {
    if (out.length >= max) break;
    if (!out.some((row) => row.address === wallet.address)) out.push(wallet);
  }
  return out;
}

/** Name for a wallet added without one. */
export function defaultLabel(existing: SavedWallet[], source: WalletSource, kindName?: string): string {
  const base = source === "connect" && kindName ? kindName : "Wallet";
  const taken = new Set(existing.map((row) => row.label));
  if (!taken.has(base) && source === "connect") return base;
  for (let n = existing.length + 1; n < existing.length + 50; n++) {
    const name = `${base} ${n}`;
    if (!taken.has(name)) return name;
  }
  return base;
}
