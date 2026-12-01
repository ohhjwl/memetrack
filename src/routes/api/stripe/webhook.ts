import { createFileRoute } from "@tanstack/react-router";

/**
 * Stripe webhook: https://www.memetrack.lol/api/stripe/webhook
 * Events to send: checkout.session.completed, invoice.paid,
 * customer.subscription.deleted, charge.refunded.
 */
export const Route = createFileRoute("/api/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { env } = await import("@/lib/env.server");
        const { verifySignature, handleEvent } = await import("@/lib/payments/stripe.server");
        const secret = env("STRIPE_WEBHOOK_SECRET");
        if (!secret) return new Response("Webhook secret not set", { status: 503 });
        const payload = await request.text();
        if (!verifySignature(payload, request.headers.get("stripe-signature"), secret)) {
          return new Response("Bad signature", { status: 400 });
        }
        try {
          const event = JSON.parse(payload) as Record<string, unknown>;
          const note = await handleEvent(event);
          console.log("[stripe webhook]", event.type, note);
          return Response.json({ received: true });
        } catch (err) {
          console.error("[stripe webhook] failed", err);
          // 500 makes Stripe retry later; grants are idempotent so a retry is safe.
          return new Response("Handler failed", { status: 500 });
        }
      },
    },
  },
});
