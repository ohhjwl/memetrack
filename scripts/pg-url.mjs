/**
 * node-postgres treats sslmode=prefer|require|verify-ca as verify-full today and prints a
 * "SECURITY WARNING" on every new connection (it was the only entry in Vercel's runtime
 * errors). Neon's connection strings say sslmode=require, so spell out the mode pg already
 * uses: same TLS checks, no warning, and no silent downgrade when pg v9 switches to libpq
 * semantics. A string that opts into libpq semantics (uselibpqcompat) is left alone.
 *
 * @param {string | undefined} url
 * @returns {string | undefined}
 */
export function pgConnectionString(url) {
  if (!url) return url;
  if (/[?&]uselibpqcompat=/i.test(url)) return url;
  return url.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|#|$)/i, "$1verify-full");
}
