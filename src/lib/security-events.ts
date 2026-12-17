import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { maskAddress, type SecurityEvent } from "@/lib/security-events-core";

/** The caller's own recent sign-ins and security changes (Settings > Account > Security). */
export const getSecurityEvents = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<SecurityEvent[]> => {
    const { listSecurityEvents } = await import("@/lib/auth/security-events.server");
    const rows = await listSecurityEvents(context.userId, 30);
    return rows.map((row) => ({ ...row, ip: maskAddress(row.ip) }));
  });
