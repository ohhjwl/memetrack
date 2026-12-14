import { createFileRoute } from "@tanstack/react-router";

/**
 * Telegram bot webhook. Telegram calls this with each message to the bot and the secret
 * header set by `ensureTelegramWebhook` (derived from TELEGRAM_BOT_TOKEN). Anything without
 * the right secret gets a 401 and is ignored. Always answers 200 to Telegram once handled,
 * so a failed command isn't re-sent over and over.
 */
export const Route = createFileRoute("/api/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { checkWebhookSecret, handleTelegramUpdate } = await import("@/lib/alerts/telegram-bot.server");
        if (!checkWebhookSecret(request.headers.get("x-telegram-bot-api-secret-token"))) {
          return new Response("unauthorized", { status: 401 });
        }
        const update = await request.json().catch(() => null);
        if (update && typeof update === "object" && typeof (update as { update_id?: unknown }).update_id === "number") {
          await handleTelegramUpdate(update as Parameters<typeof handleTelegramUpdate>[0]);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
