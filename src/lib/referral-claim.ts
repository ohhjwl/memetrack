import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { PENDING_REF_KEY, claimInvite } from "@/lib/referrals";
import { cleanRefCode } from "@/lib/referrals-core";

/**
 * Claims an invite code saved by /r/<code> or the sign-up page, once the new
 * account is signed in. Runs on the desk so it also covers the
 * sign-up → sign-in hop.
 */
export function useClaimInvite(signedIn: boolean) {
  const claim = useServerFn(claimInvite);
  const tried = useRef(false);
  useEffect(() => {
    if (!signedIn || tried.current) return;
    let code = "";
    try {
      code = cleanRefCode(localStorage.getItem(PENDING_REF_KEY));
    } catch {
      return;
    }
    if (!code) return;
    tried.current = true;
    void claim({ data: code })
      .then((res) => {
        try {
          localStorage.removeItem(PENDING_REF_KEY);
        } catch {
          // ignore
        }
        if (res.status !== "invalid") toast(res.message);
      })
      .catch(() => {
        // Leave the code in place so the next visit tries again.
        tried.current = false;
      });
  }, [signedIn, claim]);
}
