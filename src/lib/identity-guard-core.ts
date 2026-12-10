/**
 * Stops profiles from posing as MemeTrack staff or a wallet / exchange team
 * ("MemeTrack Support", "Phantom_Admin", "0fficial_m3metrack"), and bios that
 * ask for secrets. Those are how memecoin scams start. Pure, tested. The admin
 * account is exempt (checked by the caller).
 */

/** Our own name: nobody else may use it in a handle or display name. */
const OWN = ["memetrack", "memetrak", "memetracker"];

/** Brands people trust with money; fine on their own, not next to a staff word. */
const BRANDS = ["phantom", "solflare", "backpack", "jupiter", "jup", "raydium", "pumpfun", "dexscreener", "solana", "coinbase", "binance", "metamask", "rugcheck", "telegram"];

/** Words that claim authority. A handle that is only one of these is refused too. */
const STAFF = ["support", "admin", "administrator", "official", "team", "moderator", "mod", "staff", "helpdesk", "help", "security", "verify", "verification", "customercare", "care", "service", "founder", "ceo", "dev", "devs"];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "l" };

/** Lowercase, strip accents, undo common look-alike digits, keep letters only. */
export function squash(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[0134578@$!|]/g, (c) => LEET[c] ?? c)
    .replace(/[^a-z]/g, "");
}

/** Splits camelCase, snake_case and spaces into lowercase words (for "Phantom Mod" style names). */
function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[0134578@$!|]/g, (c) => LEET[c] ?? c)
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** Why a handle or display name can't be used, or "". */
export function nameProblem(raw: string): string {
  const flat = squash(raw);
  if (!flat) return "";
  if (OWN.some((own) => flat.includes(own))) return "Names with MemeTrack in them are kept for the team.";
  if (STAFF.includes(flat)) return "That name is kept for the team. Pick another.";
  const parts = words(raw);
  const staff = STAFF.filter((word) => word.length >= 4).some((word) => flat.includes(word)) || parts.some((part) => STAFF.includes(part));
  const brand = BRANDS.some((b) => flat.includes(b));
  if (brand && staff) return "Names that look like a wallet or exchange team aren't allowed.";
  return "";
}

const SECRET = /\b(seed|recovery|secret|mnemonic|backup)\s*(phrase|words?)\b|\bprivate\s*keys?\b|\b(12|24)\s*words?\b/i;

/** Why a bio can't be saved, or "". */
export function bioProblem(raw: string): string {
  return SECRET.test(raw) ? "Bios can't mention seed phrases or private keys. MemeTrack never asks for them, and neither should anyone else." : "";
}
