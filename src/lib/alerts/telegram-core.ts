/**
 * Telegram bot commands (pure, tested). The bot understands:
 *   /start <code>   link this chat to the MemeTrack account that made the code
 *   /stop, /pause   pause alerts in this chat (the link stays)
 *   /resume, /start resume alerts
 *   /status         say whether alerts are on
 *   /help           list the commands
 * `/cmd@BotName` (how commands arrive in groups) works too.
 */

export type BotCommand =
  | { kind: "link"; code: string }
  | { kind: "stop" }
  | { kind: "resume" }
  | { kind: "status" }
  | { kind: "help" };

export function parseBotCommand(text: string | undefined | null): BotCommand | null {
  const match = /^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?\s*$/i.exec(String(text ?? "").trim());
  if (!match) return null;
  const name = match[1].toLowerCase();
  const arg = match[2] ?? "";
  if (name === "start") {
    if (/^[a-z0-9]{6,32}$/i.test(arg)) return { kind: "link", code: arg.toLowerCase() };
    return { kind: "resume" };
  }
  if (name === "stop" || name === "pause" || name === "mute") return { kind: "stop" };
  if (name === "resume" || name === "unmute") return { kind: "resume" };
  if (name === "status") return { kind: "status" };
  if (name === "help") return { kind: "help" };
  return null;
}

export const BOT_HELP = [
  "MemeTrack alerts bot.",
  "/stop pauses alerts in this chat.",
  "/resume turns them back on.",
  "/status shows whether alerts are on.",
  "Pick which alerts you get in MemeTrack: Settings > Alerts.",
].join("\n");

/** Telegram refuses a chat for good: the user blocked the bot, deleted the chat, or the bot was removed. */
export function isGoneChatError(message: string) {
  return /forbidden|chat not found|user is deactivated|bot was kicked|have no rights to send/i.test(message);
}
