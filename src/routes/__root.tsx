import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { Toaster } from "sonner";
import { useEffect } from "react";
import { startErrorReporting } from "@/lib/client-errors";
import { startPwa } from "@/lib/pwa";
import { APPLE_SPLASH } from "@/lib/pwa-splash";
import appCss from "../styles.css?url";
import { A11Y_BOOT_SCRIPT } from "@/lib/a11y";
import { Analytics } from "@vercel/analytics/react";

const APP_NAME = "MemeTrack";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      { name: "description", content: "Live memecoin terminal — trending coins, traders, and callouts." },
      { name: "theme-color", content: "#0a0b0e" },
      { name: "application-name", content: APP_NAME },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: APP_NAME },
      { name: "apple-mobile-web-app-status-bar-style", content: "black" },
      { name: "format-detection", content: "telephone=no" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=IBM+Plex+Mono:wght@400;500;600;700&display=swap",
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/icon-180.png" },
      ...APPLE_SPLASH.map((splash) => ({ rel: "apple-touch-startup-image", href: splash.href, media: splash.media })),
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        {/* Applies saved text size, contrast and reduced motion before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: A11Y_BOOT_SCRIPT }} />
      </head>
      <body>
        <PwaBoot />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Toaster
          theme="dark"
          position="top-center"
          closeButton
          offset={{ top: "max(16px, env(safe-area-inset-top))" }}
          mobileOffset={{ top: "max(12px, env(safe-area-inset-top))" }}
          toastOptions={{ style: { borderRadius: "14px" } }}
        />
        <Analytics />
        <Scripts />
      </body>
    </html>
  ),
});

/** Registers the service worker and listens for the browser's install prompt. */
function PwaBoot() {
  useEffect(() => startPwa(), []);
  useEffect(() => startErrorReporting(), []);
  return null;
}
