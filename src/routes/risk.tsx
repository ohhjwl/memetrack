import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal";

export const Route = createFileRoute("/risk")({
  head: () => ({ meta: [{ title: "Risk disclosure · MemeTrack" }] }),
  component: () => <LegalPage doc="risk" />,
});
