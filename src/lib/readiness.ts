import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import type { Check } from "@/lib/readiness-core";

/**
 * Admin desk "Launch" tab: is the live site set up to take real users? Reads env vars (presence
 * and shape only; values never leave the server), migrations, the alerts scheduler and the
 * legal placeholders. The Solana fee account is checked in the browser by FeeAccountCard.
 */

export type Readiness = { checkedAt: string; checks: Check[]; accounts: number };

export const getLaunchReadiness = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Readiness> => {
    const sql = await getSql();
    const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
    if (me[0]?.role !== "admin") throw new Error("Forbidden");

    const { envChecks, legalChecks, migrationCheck, runnerCheck } = await import("@/lib/readiness-core");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { OPERATOR, GOVERNING_LAW, CONTACT_EMAIL } = await import("@/components/legal");

    // VITE_ values are baked into the build, so read what this build actually got.
    const env: Record<string, string | undefined> = {
      ...process.env,
      VITE_AUTH_ENABLED: import.meta.env.VITE_AUTH_ENABLED ?? process.env.VITE_AUTH_ENABLED,
      VITE_JUPITER_FEE_WALLET: import.meta.env.VITE_JUPITER_FEE_WALLET ?? process.env.VITE_JUPITER_FEE_WALLET,
      VITE_JUPITER_FEE_ACCOUNT: import.meta.env.VITE_JUPITER_FEE_ACCOUNT ?? process.env.VITE_JUPITER_FEE_ACCOUNT,
      VITE_EVM_FEE_WALLET: import.meta.env.VITE_EVM_FEE_WALLET ?? process.env.VITE_EVM_FEE_WALLET,
      VITE_SWAP_FEE_BPS: import.meta.env.VITE_SWAP_FEE_BPS ?? process.env.VITE_SWAP_FEE_BPS,
    };

    let origin = "";
    try {
      const request = getRequest();
      const url = new URL(request.url);
      const host = request.headers.get("x-forwarded-host") ?? url.host;
      const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
      origin = `${proto}://${host}`;
    } catch {
      /* no request */
    }

    const bundled = Object.keys(import.meta.glob("/migrations/*.sql")).map((path) => path.split("/").pop() ?? path);
    const applied = await sql<{ name: string }>`select name from _migrations`
      .then((rows) => rows.map((r) => r.name))
      .catch(() => null);
    const lastRun = await sql<{ value: string }>`select value from alert_state where key = 'last_run'`
      .then((rows) => rows[0]?.value ?? null)
      .catch(() => null);
    const accounts = await sql<{ n: number }>`select count(*)::int as n from profiles`
      .then((rows) => Number(rows[0]?.n ?? 0))
      .catch(() => 0);

    const checks: Check[] = [
      ...envChecks(env, origin),
      migrationCheck(bundled, applied),
      runnerCheck(lastRun, Date.now()),
      ...legalChecks({ operator: OPERATOR, governingLaw: GOVERNING_LAW, contactEmail: CONTACT_EMAIL }),
    ];
    return { checkedAt: new Date().toISOString(), checks, accounts };
  });
