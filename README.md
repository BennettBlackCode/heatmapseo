<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img src=".github/assets/logo.svg" alt="HeatmapSEO" width="235">
  </picture>
</p>

<p align="center">
  See where a business ranks on Google Maps at every point across town, as a color-coded heatmap.
</p>

<p align="center">
  <a href="https://heatmapseo.com">Website</a> ·
  <a href="https://app.heatmapseo.com">App</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#mcp-and-agents">MCP</a>
</p>

![A geo-grid heatmap for "plumber near me" in Austin](.github/assets/heatmap.png)

## What it does

- **Geo-grid heatmaps.** Runs the same Google Maps search from every point on a grid (up to 21×21) and maps the rank at each one.
- **Compare.** Put two dates or a competitor side by side, or swipe between them.
- **Repeating scans.** Weekly, monthly or custom schedules, with a monthly spend cap.
- **More local SEO tools.** GBP audit against competitors, citation checker, review tracking, AI visibility and prospect reports.
- **Sharing.** Public share links with the workspace's logo and colors. Workspaces have team seats.
- **MCP server.** Claude or any MCP client can list scans, read results and schedule new ones.

## Demo

![Demo: overview, open a scan, tap a pin, compare with a competitor](.github/assets/demo.gif)

[Watch the full-quality MP4](.github/assets/demo.mp4) (30 seconds).

## How to read a heatmap

Each pin is one search, run from that spot. The number is the business's rank there.

| Pin | Rank | Meaning |
|---|---|---|
| 🟢 Green | 1–3 | In the map pack. Customers here see the business first. |
| 🟡 Yellow to orange | 4–10 | On the first page, below the pack. |
| 🔴 Red | 11–20 | Listed, but rarely seen. |
| ⚪ White with a dash | Not found | Not in the top 20. |

Tap a pin to see the full results at that spot.

| Tap a pin | Compare with a competitor |
|---|---|
| ![The results list at one grid point](.github/assets/pin-drawer.png) | ![Side-by-side heatmaps for the business and a competitor](.github/assets/compare-competitor.png) |

![The overview page: recent scans with their heatmaps and rank changes](.github/assets/overview.png)

## Quickstart

You need Node 20+ and pnpm. No API keys are needed: with no DataForSEO key set, scans run on built-in demo data.

```bash
pnpm install
cp .dev.vars.example .dev.vars
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .dev.vars
echo "HEATMAPSEO_SECRET=$(openssl rand -base64 32)" >> .dev.vars
npx wrangler d1 migrations apply DB --local
pnpm dev
```

Open http://localhost:3000 and sign up. Under `pnpm dev` no email is sent: the verification link is printed in the terminal. No Cloudflare account or login is needed for any of this.

A new workspace starts on the Free plan, so most tools are locked. On your own install, give yourself every feature:

```bash
scripts/set-plan.sh you@example.com lifetime
```

To force demo data even when a DataForSEO key is set, add `HEATMAPSEO_PROVIDER=mock` to `.dev.vars`.

Checks:

```bash
pnpm test && pnpm exec tsc --noEmit && pnpm lint
```

## Configuration

Local values go in `.dev.vars`. In production, secrets are set with `wrangler secret put NAME` and plain vars live in `wrangler.jsonc`.

| Name | Required | What it does |
|---|---|---|
| `BETTER_AUTH_SECRET` | Yes | Signs sessions. 32+ random characters. |
| `HEATMAPSEO_SECRET` | Yes | Seals each workspace's saved provider keys. Never change it once keys are saved. |
| `BETTER_AUTH_URL` | Production | The app's public URL. Locally the request's host is used. |
| `ADMIN_EMAILS` | No | Comma-separated emails that can open `/admin` and set plans. A secret in production. |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | No | The platform key: Free scans and Pro's included scans. Empty means demo data. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Turns on "Continue with Google". |
| `GOOGLE_PLACES_API_KEY` | No | Autocomplete in the business picker. |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO`, `STRIPE_WEBHOOK_SECRET` | No | Billing for Pro. Any paying subscription counts as Pro. The webhook is `/api/billing/webhook`. |
| `STRIPE_PRICE_PORTAL_DOMAIN` | No | The custom portal domain add-on's monthly price. |
| `CF_SAAS_TOKEN`, `CF_SAAS_ZONE_ID`, `CF_SAAS_CNAME_TARGET`, `CF_SAAS_WORKER` | No | Custom domains for client portals, through Cloudflare for SaaS on your zone. |
| `CHATWOOT_URL`, `CHATWOOT_WEBSITE_TOKEN`, `CHATWOOT_HMAC_TOKEN` | No | A support chat bubble for signed-in users, from a Chatwoot website inbox with identity validation on. |
| `SITE_ORIGINS` | No | A marketing site on another origin (comma-separated) that may check sign-in, sign out and open the support chat. |
| `SITE_PASSWORD` | No | Basic auth in front of everything except share links and `/mcp`. |
| `EMAIL_FROM` | No | Sender address. Default `HeatmapSEO <hello@heatmapseo.com>`. |
| `EMAIL_BRAND`, `EMAIL_ACCENT` | No | The name and button colour in every email, so a self-host sends as itself. Default `HeatmapSEO`, `#18181b`. |
| `EMAIL_TIPS` | No | `off` stops the getting-started tips (hosted only). |
| `EMAIL_LOG_LINKS` | No | `1` prints email links to the log in production too. |
| `SCHEDULER_SUBREQUESTS` | No | Calls one cron tick may make. Default 40; 1000 on Workers Paid. |
| `HEATMAPSEO_PROVIDER` | No | `mock` forces demo data everywhere. |
| `CLOUDFLARE_ACCOUNT_ID` | No | Set in your shell, not `.dev.vars`: `pnpm dev` then uses the real `EMAIL` binding (needs `wrangler login`). |

<details>
<summary>Email</summary>

Email goes through Cloudflare Email Service, using the `send_email` binding `EMAIL` in `wrangler.jsonc` (`lib/server/email.ts`). Onboard your own sender domain to Email Service and set `EMAIL_FROM`, `EMAIL_BRAND` and `EMAIL_ACCENT`: every email then carries your name and colour. Without the binding, or under `pnpm dev`, mail is logged to the console instead.

Which emails go out, and when (`lib/server/lifecycle.ts`, run by the cron every 10 minutes):

| Email | When | Installs |
|---|---|---|
| Confirm email, reset password, team invite | On request | All |
| Welcome | Once the address is confirmed | All |
| Weekly portfolio update | Each person's chosen day (Settings → Emails), around 8am their time; on by default, only when there's something to report | All |
| Pro started, payment failed, cancelled | Stripe's events | With billing |
| Free scans used up, running low (240 of 300), out of scans | As it happens, once a month | With billing |
| Getting-started tips | Days 2–16 for new Free accounts, one a day at most, with an unsubscribe link | With billing |

Each send is recorded in `email_sends`, so nothing goes out twice.

</details>

<details>
<summary>Google sign-in</summary>

In Google Cloud → APIs & Services → Credentials, create an OAuth client (Web application). Add one redirect URI per host:

```
https://app.heatmapseo.com/api/auth/callback/google
http://localhost:3000/api/auth/callback/google
```

</details>

<details>
<summary>Plans</summary>

The rules live in `lib/server/entitlements.ts` and are enforced on the server.

| | Free | Pro ($39/mo) |
|---|---|---|
| Scans on the platform's key | 3 in total | 300 a month |
| On the workspace's own key | – | Unlimited (fair use) |
| Grid | up to 9×9 | up to 9×9, or 21×21 on its own key |
| Repeating scans | none | up to 100 active |
| Other tools, white label, agents | upgrade prompt | included |
| Team | 1 seat | 5 seats |
| Share links | "Made with HeatmapSEO" badge | the workspace's branding |

Included scans count as 9×9 grids, reset on the 1st of each month (UTC) and don't roll over. Grids bigger than 9×9 run on the workspace's own key, uncounted. A hidden monthly ceiling on platform spend backs them up. `lifetime` has Pro's rules and is granted by hand; workspaces stored as `starter` or `agency` (the plans before Pro) read as Pro. Admins set plans at `/admin` or with:

```bash
scripts/set-plan.sh <owner-email> <free|pro|lifetime> [--local|--remote]
```

</details>

<details>
<summary>Accounts and workspaces</summary>

- **Auth.** Better Auth on D1 (`lib/server/auth.ts`): email and password with verification and reset, optional Google sign-in, cookie sessions.
- **Workspaces** are Better Auth organizations. Each user gets one on first visit. Owners and admins invite by email from Settings → Team.
- **Tenancy.** Every customer-data table has `org_id`, and every query is scoped to the signed-in workspace (`lib/server/workspace.ts`). Share links are public by token.
- **Provider keys** are saved per workspace and sealed with `HEATMAPSEO_SECRET`.
- **Pre-accounts data** belongs to a workspace with id `legacy`. An admin can claim it at `/admin`.

</details>

## Deploy

The app runs on Cloudflare Workers with a D1 database. `wrangler.jsonc` is the hosted install's config, so make it yours first:

1. Create a database with `npx wrangler d1 create heatmapseo` and put its id in `database_id`.
2. Change `name`, and the `WORKER_SELF_REFERENCE` service to the same name.
3. Change `routes` to your domain, and `BETTER_AUTH_URL` and `EMAIL_FROM` in `vars`.
4. Delete the vars you don't use: Stripe, `CF_SAAS_*`, `CHATWOOT_URL`, `CHATWOOT_WEBSITE_TOKEN` and `SITE_ORIGINS`.
5. For email, onboard your sending domain to Cloudflare Email Service, or delete the `send_email` block and mail is logged instead.

Then:

```bash
npx wrangler secret put BETTER_AUTH_SECRET
npx wrangler secret put HEATMAPSEO_SECRET
npx wrangler secret put ADMIN_EMAILS
npx wrangler d1 migrations apply DB --remote
pnpm run deploy
scripts/set-plan.sh you@example.com lifetime --remote   # after you sign up
```

A cron trigger runs every 2 minutes to start due scans and collect running ones (`lib/server/scheduler.ts`).

## MCP and agents

The app serves an MCP endpoint that acts as one workspace.

- **Endpoint:** `https://app.heatmapseo.com/mcp` (or `/mcp` on your own host)
- **Auth:** `Authorization: Bearer hs_...`. Create a key in Settings → API keys.

```json
{
  "mcpServers": {
    "heatmapseo": {
      "type": "http",
      "url": "https://app.heatmapseo.com/mcp",
      "headers": { "Authorization": "Bearer hs_your_key" }
    }
  }
}
```

Tools cover scans, schedules, GBP audits, citations, reviews, AI visibility, clients and budget. Tools that spend money have a matching estimate tool and take a `maxCostUsd` ceiling. An agent skill with the full workflow is in `skills/heatmapseo/SKILL.md`.

## Project layout

```
app/              Next.js routes
  (auth)/         sign-in, sign-up, reset, invitations
  (dashboard)/    overview, clients, tools, settings, admin
  api/            JSON routes, scoped to the signed-in workspace
  mcp/            the MCP endpoint
  share/          public share pages, by token
components/       UI
lib/server/       auth, workspaces, plans, scheduler, spend, one module per tool
tools/            geo-grid, GBP audit, AI visibility, citations, reviews, prospects
migrations/       D1 schema
skills/           the agent skill
tests/            node:test suites
custom-worker.ts  Worker entry: the gate and the cron handler
```

Stack: Next.js 16 (App Router) on Cloudflare Workers via `@opennextjs/cloudflare`, D1, Better Auth, Tailwind v4, MapLibre with OpenFreeMap tiles, and the MCP TypeScript SDK.

## License

[AGPL-3.0](LICENSE). Copyright (c) 2026 Bold Slate LLC. You can use, change and self-host HeatmapSEO for free. If you run a changed version as a service for other people, you must share your changes under the same license. Third-party code is credited in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
