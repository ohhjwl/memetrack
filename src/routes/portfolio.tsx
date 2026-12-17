import { createFileRoute, redirect } from "@tanstack/react-router";

/** Short link people type or bookmark: /portfolio opens that section of the desk. */
export const Route = createFileRoute("/portfolio")({
  beforeLoad: () => {
    throw redirect({ href: "/app?tab=portfolio", statusCode: 302 });
  },
});
