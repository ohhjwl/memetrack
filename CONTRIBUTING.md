# Contributing to MemeTrack

Thanks for looking. MemeTrack is a small, opinionated project, so a quick issue before a big pull request saves everyone time.

## Set up

You need Node.js 22 or newer.

```bash
git clone https://github.com/ohhjwl/memetrack.git
cd memetrack
npm install
cp .env.example .env     # set BETTER_AUTH_SECRET (32+ random characters); leave DATABASE_URL empty for a local database
npm run dev              # http://localhost:8080
```

The first account you create is the admin. Without a `DATABASE_URL` the app uses an embedded PGLite database that resets when the dev server restarts.

Never commit real keys. `.env` files are git-ignored; if you need a new setting, add its name (with no value) to `.env.example` and document it in `DEPLOY.txt`.

## Before you open a pull request

Run what CI runs:

```bash
npm run ci      # migrations check, typecheck, tests, lint
npm run build   # needs the same env as a deploy; at least BETTER_AUTH_SECRET
```

- Lint is at zero warnings. Please keep it there.
- Put rules and calculations in a small pure `*-core.ts` file and test it in a `*.test.ts` next to it (`node:test`, no extra framework). UI components stay thin.
- Changing the database? Add the next numbered file in `migrations/` (never edit one that has shipped). `npm run check:migrations` checks the sequence.
- A public server function that calls an upstream (RPC, DexScreener, and so on) must be added to `HEAVY_FUNCTIONS` in `src/lib/security-core.ts` so it is rate limited.
- UI: keep the Ink & Lime look (see `src/styles.css`), check desktop and a phone-sized window, and keep it keyboard and screen-reader friendly (labels, focus, contrast). Respect Reduce motion.
- Money paths (swaps, fees, orders, payments) need extra care: add tests, and say in the pull request exactly how you checked them.

## Pull requests

- Branch from `main`, keep a pull request to one change, and describe what and why. Screenshots help for UI work.
- Vercel posts a preview link on each pull request. Sign-in does not work on preview links (the auth URL is the production domain), so say how you tested.
- Be kind in reviews. By contributing you agree your work is released under the [MIT license](LICENSE).

## Security problems

Do not file these as public issues. See [SECURITY.md](SECURITY.md).
