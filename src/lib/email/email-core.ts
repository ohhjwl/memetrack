/**
 * The emails MemeTrack sends and what a failed send means. Pure, tested in email-core.test.ts.
 * Table layout and inline styles only, so they render in Gmail, Outlook and Apple Mail, and every
 * email has a plain-text twin. Colours are the Ink & Lime theme.
 */

export type Email = { subject: string; html: string; text: string };

const C = { page: "#0b0d10", card: "#14171c", line: "#262b33", fg: "#f4f5f7", muted: "#b4bac5", faint: "#858d9b", lime: "#c8f169", ink: "#0b0d10" };
const FONT = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

type Layout = { site: string; preheader: string; heading: string; body: string[]; button?: { label: string; href: string }; footnote: string };

/** `body` and `footnote` are plain text and get escaped here. */
function layout(l: Layout): string {
  const p = (text: string) => `<p style="margin:0 0 16px;font:15px/1.6 ${FONT};color:${C.muted};">${esc(text)}</p>`;
  const button = l.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-radius:999px;background:${C.lime};"><a href="${esc(l.button.href)}" style="display:inline-block;padding:14px 26px;font:600 15px/1 ${FONT};color:${C.ink};text-decoration:none;border-radius:999px;">${esc(l.button.label)}</a></td></tr></table>
<p style="margin:0 0 16px;font:13px/1.6 ${FONT};color:${C.faint};">Button not working? Paste this into your browser:<br><a href="${esc(l.button.href)}" style="color:${C.lime};word-break:break-all;">${esc(l.button.href)}</a></p>`
    : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${esc(l.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;">${esc(l.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page};"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:0 4px 20px;"><a href="${esc(l.site)}" style="font:700 18px/32px ${FONT};color:${C.fg};text-decoration:none;"><img src="${esc(l.site)}/icon-192.png" width="32" height="32" alt="" style="border:0;border-radius:8px;vertical-align:middle;margin-right:10px;">MemeTrack</a></td></tr>
<tr><td bgcolor="${C.card}" style="padding:32px 28px 16px;background:${C.card};border:1px solid ${C.line};border-radius:20px;">
<h1 style="margin:0 0 16px;font:700 26px/1.2 ${FONT};color:${C.fg};">${esc(l.heading)}</h1>
${l.body.map(p).join("\n")}
${button}
</td></tr>
<tr><td style="padding:20px 4px;font:13px/1.6 ${FONT};color:${C.faint};">${esc(l.footnote)}</td></tr>
</table></td></tr></table></body></html>`;
}

export function resetPasswordEmail(input: { site: string; url: string; minutes: number }): Email {
  const intro = `Someone asked to reset the password for the MemeTrack account with this email address. The link works once, for ${input.minutes} minutes.`;
  const footnote = "Didn't ask for this? Ignore this email and your password stays the same. MemeTrack will never ask for your seed phrase or private key.";
  return {
    subject: "Reset your MemeTrack password",
    html: layout({ site: input.site, preheader: `This link works for ${input.minutes} minutes.`, heading: "Reset your password", body: [intro], button: { label: "Choose a new password", href: input.url }, footnote }),
    text: ["Reset your password", intro, input.url, footnote].join("\n\n"),
  };
}

export function passwordChangedEmail(input: { site: string }): Email {
  const url = `${input.site}/login?mode=login&forgot=1`;
  const body = ["The password for your MemeTrack account was just changed with a reset link, and every device was signed out.", "If this was you, there's nothing to do. If it wasn't, reset it again now and change the password on your email account too."];
  const footnote = "MemeTrack will never ask for your seed phrase or private key.";
  return {
    subject: "Your MemeTrack password was changed",
    html: layout({ site: input.site, preheader: "Wasn't you? Reset it again now.", heading: "Your password was changed", body, button: { label: "This wasn't me", href: url }, footnote }),
    text: ["Your password was changed", ...body, `Reset it: ${url}`, footnote].join("\n\n"),
  };
}

export function testEmail(input: { site: string }): Email {
  const body = ["Email is working. People who forget their password can now get a reset link on their own."];
  return {
    subject: "MemeTrack email is working",
    html: layout({ site: input.site, preheader: "Password reset by email is on.", heading: "Email is working", body, footnote: "Sent from the Launch tab of your admin desk." }),
    text: ["Email is working", ...body].join("\n\n"),
  };
}

/** What a refused send means for the admin and what to do about it. */
export function explainEmailError(status: number, message: string): string {
  if (/domain is not verified|not verified/i.test(message)) return "Resend hasn't verified the domain in EMAIL_FROM yet. Check the DNS records in Porkbun, then press Verify in Resend.";
  if (/only send testing emails/i.test(message)) return "Resend only lets you email yourself until a domain is verified. Add memetrack.lol in Resend, and use it in EMAIL_FROM.";
  if (status === 401 || /api key is invalid/i.test(message)) return "Resend didn't accept RESEND_API_KEY. Make a new key and paste it into Vercel again.";
  if (/invalid.*from|from.*invalid/i.test(message)) return "EMAIL_FROM isn't written correctly. Use: MemeTrack <hello@memetrack.lol>";
  if (/quota/i.test(message)) return "Resend's sending limit for the day or month is used up.";
  if (status === 429) return "Resend is busy. Try again in a minute.";
  return `Resend refused the email (${status})${message ? `: ${message.slice(0, 200)}` : "."}`;
}

/** Looks like "hello@memetrack.lol" or "MemeTrack <hello@memetrack.lol>". */
export function isFromAddress(value: string): boolean {
  return /^(?:[^<>@]+<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/.test(value.trim());
}
