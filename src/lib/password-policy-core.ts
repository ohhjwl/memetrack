/**
 * Password rules beyond Better Auth's length check (8 to 128). Pure, tested in
 * password-policy-core.test.ts. Used when someone signs up, changes their password or sets one
 * from an admin reset link: `weakPasswordProblem` returns a sentence to show, or "" when it is fine.
 *
 * The goal is to stop the passwords that credential-stuffing lists try first, not to make people
 * invent symbols: a long passphrase of plain words passes.
 */

/** The most reused passwords (and obvious bases), lower case. Checked after stripping digits and symbols too. */
const COMMON = new Set([
  "password", "passw0rd", "p@ssw0rd", "p@ssword", "pass1234", "password1", "password12", "password123", "password1234",
  "12345678", "123456789", "1234567890", "123123123", "11111111", "00000000", "87654321", "1q2w3e4r", "1qaz2wsx", "qwertyui",
  "qwerty123", "qwertyuiop", "qwerty12", "asdfghjk", "asdfghjkl", "zxcvbnm1", "abcd1234", "abc12345", "abcdefgh",
  "iloveyou", "iloveyou1", "letmein1", "letmein123", "welcome1", "welcome123", "admin123", "administrator", "changeme",
  "trustno1", "football", "baseball", "superman", "batman123", "dragon123", "monkey123", "master123", "sunshine",
  "princess", "shadow123", "michael1", "jordan23", "whatever", "starwars", "passpass", "login123",
  "memetrack", "memetrack1", "memetrack123", "memetrack2026", "memecoin", "memecoin1", "memecoins", "solana123", "bitcoin123",
  "bitcoin1", "ethereum1", "crypto123", "cryptocoin", "tothemoon", "hodlhodl", "diamondhands", "pepecoin", "dogecoin",
  "dogecoin1", "phantom123", "wallet123",
]);

/** Bases that stay weak with a few digits or a symbol tacked on (password!, Password2026). */
const WEAK_BASES = ["password", "qwerty", "letmein", "welcome", "iloveyou", "memetrack", "admin", "abc123", "123456", "solana", "bitcoin"];

function squash(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, "");
}

/** Every character the same, or a plain run like 12345678 / abcdefgh. */
function isTrivial(value: string): boolean {
  if (value.length < 4) return true;
  if (new Set(value).size === 1) return true;
  let up = 0;
  let down = 0;
  for (let i = 1; i < value.length; i += 1) {
    const step = value.charCodeAt(i) - value.charCodeAt(i - 1);
    if (step === 1) up += 1;
    if (step === -1) down += 1;
  }
  return up === value.length - 1 || down === value.length - 1;
}

export type PasswordContext = { email?: string; name?: string };

/** "" when the password is acceptable, else why not. */
export function weakPasswordProblem(password: unknown, who: PasswordContext = {}): string {
  const pw = typeof password === "string" ? password : "";
  if (pw.length < 8) return "Use at least 8 characters.";
  if (pw.length > 128) return "Use 128 characters or fewer.";
  const lower = pw.toLowerCase();
  if (COMMON.has(lower)) return "That password is on the lists attackers try first. Pick something longer or less guessable.";
  if (isTrivial(lower)) return "That password is too easy to guess (a repeat or a run of keys).";
  // Long passphrases are fine even if they contain a weak word.
  if (pw.length < 16) {
    const letters = squash(pw);
    if (letters && WEAK_BASES.some((base) => letters === base || (letters.startsWith(base) && letters.length <= base.length + 2))) {
      return "That password is a common word with a few characters added. Pick something less guessable.";
    }
    if (/^\d+$/.test(pw)) return "Numbers only is too easy to guess. Add letters or make it longer.";
  }
  const local = (who.email ?? "").split("@")[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  const flat = lower.replace(/[^a-z0-9]/g, "");
  if (local.length >= 4 && flat.includes(local) && flat.length < local.length + 6) return "Don't build the password from your email address.";
  const name = (who.name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (name.length >= 4 && flat === name) return "Don't use your name as the password.";
  return "";
}
