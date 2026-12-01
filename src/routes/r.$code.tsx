import { useEffect } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PENDING_REF_KEY } from "@/lib/referrals";
import { cleanRefCode } from "@/lib/referrals-core";

/** Invite link: memetrack.lol/r/<code>. Keeps the code for the new account, then opens sign-up. */
export const Route = createFileRoute("/r/$code")({
  component: InviteLink,
});

function InviteLink() {
  const { code } = Route.useParams();
  const navigate = useNavigate();
  useEffect(() => {
    const clean = cleanRefCode(code);
    if (clean) {
      try {
        localStorage.setItem(PENDING_REF_KEY, clean);
      } catch {
        // Private mode: the ?ref on the sign-up page still carries it this visit.
      }
    }
    void navigate({ to: "/login", search: clean ? { ref: clean } : {}, replace: true });
  }, [code, navigate]);
  return <div className="grid h-dvh place-items-center bg-bg text-sm text-muted">Opening your invite…</div>;
}
