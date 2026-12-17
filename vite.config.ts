import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";
import { isMigrationFile } from "./scripts/migration-plan.mjs";

/** The files `src/lib/db.ts` globs — same directory, same non-recursive scope. */
function hasGlobbedMigrations(root: string): boolean {
  try {
    return readdirSync(join(root, "migrations")).some(isMigrationFile);
  } catch {
    return false;
  }
}

/**
 * Finish PGLite bootstrap during dev-server setup (before traffic). Vite awaits
 * async `configureServer` hooks. Production: `src/lib/db` kicks `ensureDbReady`
 * on import.
 *
 * Vite awaiting the hook puts this on time-to-first-render, so an app with no
 * migrations — no schema to apply — skips it entirely rather than paying for a
 * PGLite instance it never queries.
 */
function pgliteBootstrapPlugin(): Plugin {
  return {
    name: "app-builder:pglite-bootstrap",
    apply: "serve",
    async configureServer(server) {
      if (!hasGlobbedMigrations(server.config.root)) return;
      try {
        const mod = (await server.ssrLoadModule("/src/lib/db.ts")) as {
          ensureDbReady?: () => Promise<void>;
        };
        if (typeof mod.ensureDbReady === "function") {
          await mod.ensureDbReady();
        }
      } catch (err) {
        console.error("[app-builder] DB bootstrap failed:", err);
        throw err;
      }
    },
  };
}

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// The dev server starts once `src/router.tsx` and `src/routes/` exist — see
// AGENTS.md § "First scaffold".
/**
 * Candidate full policy (report-only for now). Scripts only from this site (plus inline, which
 * TanStack's hydration and the display-prefs boot script need) and Vercel's analytics; data from
 * any https/wss host (DexScreener, RPCs, Jupiter fallbacks run in the browser).
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https: wss:",
  "frame-src 'self' https:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' data: blob:",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "report-uri /api/client-errors",
].join("; ");

export default defineConfig(({ command, isPreview }) => ({
  // Short build id for crash reports (Admin desk > Errors): which deploy an error came from.
  define: { __RELEASE__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 7)) },
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  // Native image renderer for share cards: load it from node_modules, never bundle it.
  optimizeDeps: { exclude: ["@resvg/resvg-js"] },
  ssr: { external: ["@resvg/resvg-js"], optimizeDeps: { exclude: ["@resvg/resvg-js"] } },
  plugins: [
    pgliteBootstrapPlugin(),
    // Dev-only /__app-env, read by scripts/check-auth-invariant.mjs.
    appEnvPlugin(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro.
    grokPwaPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro({
            preset: "vercel",
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
            // Basic hardening the Grok export never set. Framing is refused so the desk (which
            // asks wallets to sign) can't be clickjacked inside someone else's page.
            routeRules: {
              "/**": {
                headers: {
                  "X-Frame-Options": "DENY",
                  // Framing refused; no <base> hijack, plugin objects, or forms posting off-site.
                  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
                  // The full policy runs report-only first: the browser enforces nothing, it only reports
                  // what it would block to /api/client-errors (admin Errors desk, source "csp"). Once a
                  // week of real wallet swaps shows no reports, move it into the header above. SECURITY.md.
                  "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY,
                  "Strict-Transport-Security": "max-age=63072000",
                  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
                  "X-Content-Type-Options": "nosniff",
                  "Referrer-Policy": "strict-origin-when-cross-origin",
                  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                },
              },
              // Widget pages may be framed by any site (public numbers and links only; the desk stays
              // unframeable). Vercel applies the most specific rule's headers; at runtime
              // server/middleware/embed-frame.ts drops the X-Frame-Options the rule above adds.
              "/embed/**": {
                headers: {
                  "Content-Security-Policy": "frame-ancestors *; base-uri 'self'; object-src 'none'",
                  // Same report-only policy but framing allowed, in case the platform merges this
                  // rule with the site-wide one (the embed-frame middleware also drops it).
                  "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY.replace("frame-ancestors 'none'", "frame-ancestors *"),
                  "Strict-Transport-Security": "max-age=63072000",
                  "X-Content-Type-Options": "nosniff",
                  "Referrer-Policy": "strict-origin-when-cross-origin",
                  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
                },
              },
            },
          }),
        ]
      : []),
    viteReact(),
  ],
}));
