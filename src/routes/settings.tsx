import { createFileRoute, redirect } from "@tanstack/react-router";

/** Short link people type or bookmark: /settings opens that section of the desk. */
export const Route = createFileRoute("/settings")({
  beforeLoad: () => {
    throw redirect({ href: "/app?tab=settings", statusCode: 302 });
  },
});
