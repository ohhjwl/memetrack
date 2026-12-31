# Password reset emails

"Forgot password?" emails a reset link once two keys are set in Vercel. Until then it asks people to
message MemeTrack on Instagram, and nothing else changes. Resend's free plan covers 100 emails a day.

Never paste keys into a chat. Type them only into Vercel.

## 1. Add memetrack.lol in Resend

[resend.com/domains](https://resend.com/domains) → **Add domain** → `memetrack.lol`. Resend then lists the
DNS records to add. Keep that page open.

## 2. Copy the records into Porkbun

memetrack.lol's DNS is at Porkbun, not Vercel. Porkbun → **Domain Management** → `memetrack.lol` →
**DNS**. Add each record exactly as Resend shows it:

| Type | Host | Answer | Priority |
| --- | --- | --- | --- |
| MX | `send` | from Resend | 10 |
| TXT | `send` | from Resend, starts `v=spf1` | |
| TXT | `resend._domainkey` | from Resend, a long key | |

Type only the part shown under Host. Porkbun adds `.memetrack.lol` itself. Don't change the records that
are already there; they run the website.

## 3. Wait for "Verified"

In Resend press **Verify DNS Records**. It often takes a few hours and can take up to 72. Emails to other
people are refused until it says Verified.

## 4. Add the keys to Vercel

Resend → **API Keys** → create one with **Sending access**. Then in Vercel → memetrack → **Settings** →
**Environment Variables**, for Production:

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | the `re_…` key (Secret) |
| `EMAIL_FROM` | `MemeTrack <hello@memetrack.lol>` |
| `EMAIL_REPLY_TO` | optional, an inbox you read |

Redeploy, because Vercel only applies new keys to new deployments.

## 5. Check it

Admin desk → **Launch** → **Password reset emails** → **Send me a test email**. If something is wrong, the
message there says what to fix.
