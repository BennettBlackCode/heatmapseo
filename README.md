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
  <a href="https://github.com/BennettBlackCode/heatmapseo/actions/workflows/ci.yml"><img src="https://github.com/BennettBlackCode/heatmapseo/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0"></a>
  <a href="https://www.tensorblock.co/mcp/servers/github-bennettblackcode-heatmapseo-a796c418"><img src="https://mcp-index.tensorblock.co/v1/servers/github-bennettblackcode-heatmapseo-a796c418/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
</p>

<p align="center">
  <a href="https://heatmapseo.com">Website</a> ·
  <a href="https://app.heatmapseo.com">App</a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#deploy">Deploy</a> ·
  <a href="#mcp-and-agents">MCP</a>
</p>

![A geo-grid heatmap for "plumber near me" in Austin](.github/assets/heatmap.png)

## What it does

- **Geo-grid heatmaps.** Runs the same Google Maps search from every point on a grid (up to 21×21) and maps the rank at each one. The grid centres on the business, or on any town, ZIP code or address you type, and you can switch single points off.
- **The Google Search 3-pack.** A scan can also check the 3-pack, the map box on Google Search, which Google ranks a little differently from the Maps app. It reads the top 10 there for the same price as a Maps point.
- **Compare.** Put two dates or a competitor side by side, or swipe between them.
- **Repeating scans.** Run the first scan in Instant mode, then repeat weekly, monthly or on a custom schedule. Repeats use Standard in the background. You can set a monthly spend cap.
- **More local SEO tools.** GBP audit against competitors, citation checker, review tracking, AI visibility and prospect reports.
- **Sharing.** Public share links with the workspace's logo and colors. Workspaces have team seats.
- **Heatmap images.** Every scan has a PNG of its heatmap, with the business, keyword, numbers and branding, at `/share/<token>/heatmap.png` for anyone with the link and at `/api/geogrid/scans/<id>/heatmap.png` for the workspace. It's also the share link's preview image in chats and social posts.
- **MCP server.** Claude or any MCP client can list scans, read results and schedule new ones. `get_scan` sends the heatmap as an image, so the agent sees the map itself.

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

You need Node 22.18 or newer and pnpm 10. No API keys are needed: with no DataForSEO key set, scans run on built-in demo data.

```bash
pnpm install
cp .dev.vars.example .dev.vars
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .dev.vars
echo "HEATMAPSEO_SECRET=$(openssl rand -base64 32)" >> .dev.vars
npx wrangler d1 migrations apply DB --local
pnpm dev
```

Open http://localhost:3000 and sign up. Under `pnpm dev` no email is sent: the verification link is printed in the terminal. No Cloudflare account or login is needed for any of this. On demo data, any business name you type in the picker gets sample results.

Your local install works like a self-host: it has no plans, so every workspace has every tool with no scan limits. (`.dev.vars.example` sets `HEATMAPSEO_HOSTED=false`, which turns off the hosted app's marker in `wrangler.jsonc`.)

On a self-host, new scans default to Instant. Keep the tab open to watch results arrive, or choose Standard to run in the background at a lower cost. Scheduled repeats always use Standard. DataForSEO bills the key saved in the workspace's Settings, or the install's key if the workspace hasn't saved one.

To force demo data even when a DataForSEO key is set, add `HEATMAPSEO_PROVIDER=mock` to `.dev.vars`.

Checks:

```bash
pnpm test && pnpm typecheck && pnpm lint
```

## Configuration

Local values go in `.dev.vars`. In production, plain vars go under `vars` in the Wrangler config (`wrangler.selfhost.jsonc` on a self-host) and secrets are set with `npx wrangler secret put NAME`.

| Name | Required | What it does |
|---|---|---|
| `BETTER_AUTH_SECRET` | Yes | Signs sessions. 32+ random characters. |
| `HEATMAPSEO_SECRET` | Yes | Seals each workspace's saved provider keys. Never change it once keys are saved. |
| `BETTER_AUTH_URL` | Production | The app's public URL. Locally the request's host is used. |
| `ADMIN_EMAILS` | No | Comma-separated emails that can open `/admin`, which lists every workspace (and sets plans where billing is on). A secret in production. |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | No | The install's key, which every workspace's scans run on until it saves its own. On the hosted app it runs Free scans and Pro's included scans. Empty means demo data. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Turns on "Continue with Google". |
| `GOOGLE_PLACES_API_KEY` | No | Autocomplete in the business picker. |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_PRO`, `STRIPE_WEBHOOK_SECRET` | No | Billing for Pro. The key needs Prices read access. Checkout uses the configured monthly USD price when it matches the plan, otherwise it uses the same product with the plan’s current inline price. Any paying subscription counts as Pro. The webhook is `/api/billing/webhook`. Without the first two there are no plans. |
| `STRIPE_PRICE_PORTAL_DOMAIN` | No | The custom portal domain add-on's monthly price. |
| `CF_SAAS_TOKEN`, `CF_SAAS_ZONE_ID`, `CF_SAAS_CNAME_TARGET`, `CF_SAAS_WORKER` | No | Custom domains for client portals, through Cloudflare for SaaS on your zone. |
| `CHATWOOT_URL`, `CHATWOOT_WEBSITE_TOKEN`, `CHATWOOT_HMAC_TOKEN` | No | A support chat bubble for signed-in users, from a Chatwoot website inbox with identity validation on. |
| `GOOGLE_ANALYTICS_ID` | No | A Google Analytics measurement ID (`G-…`). Counts visits to the sign-up page and new accounts. It never loads in workspaces, client portals or share links. |
| `POSTHOG_PROJECT_TOKEN`, `POSTHOG_HOST` | No | Hosted only. Set both as Worker secrets. The marketing site sends page views and sign-up clicks to `/api/acquisition`. The app adds the sign-up page view alongside Google Analytics and records new accounts through Better Auth. Join `sign_up` to the first `$pageview` by `$session_id` for its landing page, referring domain and campaign. `agent_browser` describes the browser only. |
| `SITE_ORIGINS` | No | A marketing site on another origin (comma-separated) that may check sign-in, sign out and open the support chat. |
| `SITE_PASSWORD` | No | Basic auth in front of everything except share links and `/mcp`. |
| `EMAIL_FROM` | No | Sender address. Default `HeatmapSEO <hello@heatmapseo.com>`. |
| `EMAIL_BRAND`, `EMAIL_ACCENT` | No | The name and button colour in every email, so a self-host sends as itself. Default `HeatmapSEO`, `#18181b`. |
| `EMAIL_TIPS` | No | `off` stops the getting-started tips (hosted only). |
| `EMAIL_LOG_LINKS` | No | `1` prints email links to the log in production when the `EMAIL` binding exists but can't send yet. Without the binding, links are always logged. |
| `SCHEDULER_SUBREQUESTS` | No | Calls one cron tick may make. Default 40; 1000 on Workers Paid. |
| `HEATMAPSEO_PROVIDER` | No | `mock` forces demo data everywhere. |
| `HEATMAPSEO_HOSTED` | No | `true` marks the hosted app, and `wrangler.jsonc` sets it. Plans then always apply, even if the Stripe settings go missing. Never set it on a self-host. |
| `CLOUDFLARE_ACCOUNT_ID` | No | Set in your shell, not `.dev.vars`: `pnpm dev` then uses the real `EMAIL` binding (needs `wrangler login`). |

<details>
<summary>Email</summary>

Email goes through Cloudflare Email Service, using the `send_email` binding `EMAIL` in `wrangler.jsonc` (`lib/server/email.ts`). Onboard your own sender domain to Email Service and set `EMAIL_FROM`, `EMAIL_BRAND` and `EMAIL_ACCENT`: every email then carries your name and colour. On a self-host, `pnpm run selfhost --email-from "Your Name <you@yourdomain.com>"` adds the binding and the sender. Without the binding, or under `pnpm dev`, mail is logged to the console instead, links included, so `wrangler tail` shows them.

Which emails go out, and when (`lib/server/lifecycle.ts`, run by the cron every 10 minutes):

| Email | When | Installs |
|---|---|---|
| Confirm email, reset password, team invite | On request | All |
| Welcome | Once the address is confirmed | All |
| Weekly portfolio update | Each person's chosen day (Settings → Emails), around 8am their time; on by default, only when there's something to report | All |
| Pro started, payment failed, cancelled | Stripe's events | With billing |
| Free scans used up, running low (80 of 100), out of scans | As it happens, once a month | With billing |
| Getting-started tips | Days 2–16 for new Free accounts, one a day at most, with an unsubscribe link | With billing |

Each send is recorded in `email_sends`, so nothing goes out twice.

</details>

<details>
<summary>Google sign-in</summary>

In Google Cloud → APIs & Services → Credentials, create an OAuth client (Web application). Add one redirect URI per host:

```
https://<your app's host>/api/auth/callback/google
http://localhost:3000/api/auth/callback/google
```

Then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, in `.dev.vars` locally and as secrets in production.

</details>

<details>
<summary>Plans</summary>

Plans apply on the hosted app, which `wrangler.jsonc` marks with `HEATMAPSEO_HOSTED`, and on any install where Stripe is set up. If the hosted app ever loses its Stripe settings, workspaces keep their stored plans and an error is logged. On any other install, every workspace has every tool with no limits. Grids go up to 21×21, Instant and repeating scans run on the install's DataForSEO key, teams have no seat limit, share links carry no badge, and nothing is counted. Only a workspace's own monthly spend cap applies, if it sets one. Nothing about plans or billing is shown.

The rules live in `lib/server/entitlements.ts` and are enforced on the server.

| | Free | Pro ($29/mo) |
|---|---|---|
| Scans on the platform's key | 3 in total | 100 a month |
| On the workspace's own key | – | Unlimited (fair use) |
| Grid | up to 9×9 | up to 9×9, or 21×21 on its own key |
| Repeating scans | none | up to 100 active |
| Other tools, white label, agents | upgrade prompt | included |
| Team | 1 seat | 5 seats |
| Share links | "Made with HeatmapSEO" badge | the workspace's branding |

In the app, free and included scans default to Instant. Keep the tab open while results arrive, or choose Standard to run in the background. Scheduled repeats always use Standard. Both speeds count one scan per keyword and source up to 9×9. The paid allowance resets on the 1st of each month (UTC). Unused scans don't roll over. Grids bigger than 9×9 run on the workspace's own key, uncounted. A hidden monthly ceiling on platform spend backs them up. `lifetime` has Pro's rules and is granted by hand; workspaces stored as `starter` or `agency` (the plans before Pro) read as Pro. On the hosted app, admins set plans at `/admin` or with this script, which a self-host doesn't need:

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

HeatmapSEO runs on Cloudflare Workers with a D1 database, and it needs the Workers Paid plan ($5/mo). The Worker is bigger than the Free plan's 3 MB limit, and drawing a heatmap image takes more CPU time than the Free plan allows. `wrangler.jsonc` is the hosted app's config, so leave it as it is and let the setup script write your own:

```bash
npx wrangler login
pnpm run selfhost --admin you@example.com
```

`pnpm run selfhost` creates a D1 database and writes `wrangler.selfhost.jsonc` with your Worker name and database, on workers.dev with no custom routes. Then it applies the migrations, builds, deploys, and sets `BETTER_AUTH_SECRET` and `HEATMAPSEO_SECRET` to random values. It prints your app's URL at the end. The Worker is named `heatmapseo-` plus 4 random letters and digits unless you pass `--name`. A first install stops if your account already has a Worker or D1 database with that name, so it never replaces another app. Add `--dry-run` to see the config first, `--domain seo.example.com` to serve the app on your own domain, or `--help` for every option. To update later, pull and run it again: it keeps your database, secrets and settings. Keep `wrangler.selfhost.jsonc`, because later runs use it to find your Worker. If a run stops partway, for example when Cloudflare's API times out, run the same command again. It picks up where it left off and keeps the options you gave it.

Next, sign up. Until email is set up, the confirmation link goes to the Worker's log, so keep `npx wrangler tail --config wrangler.selfhost.jsonc` running while you sign up. Your install has no billing, so it has no plans and every workspace has every feature from the start.

A cron trigger runs every 2 minutes to start due scans and collect running ones (`lib/server/scheduler.ts`). Billing, the support chat and custom portal domains are extras of the hosted app. Each one stays off until its settings are added, and [AGENTS.md](AGENTS.md#what-a-self-host-can-leave-out) lists them.

### Deploy with an AI agent

Open the repo in Claude Code, or another coding agent, and ask it to "deploy this to my Cloudflare account". It follows [AGENTS.md](AGENTS.md): it asks which email you'll sign up with, checks your Wrangler login, shows you the config, runs `pnpm run selfhost` and walks you through the first sign-in.

## MCP and agents

The app serves an MCP endpoint that acts as one workspace.

- **Endpoint:** `https://app.heatmapseo.com/mcp` (or `/mcp` on your own host)
- **Sign in:** give Claude, ChatGPT, Claude Code or Cursor the endpoint and it opens HeatmapSEO for you to sign in and agree (OAuth 2.1 with PKCE and dynamic client registration). The workspace's owner and admins can connect apps, and disconnect them in Settings → API keys.
- **Or an API key:** for agents that can't open a browser, create a key in Settings → API keys and send it as `Authorization: Bearer hs_...`.

A client can connect and list the tools without either, which is what MCP directories read. Calling a tool needs one. With an API key:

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

`get_scan` returns the heatmap as a PNG (MCP image content) next to its text summary, so Claude reads the map the way a person would. The text links the image too: `/api/geogrid/scans/<id>/heatmap.png` opens with the same API key in the `Authorization` header, and `/share/<token>/heatmap.png` opens for anyone while the scan's share link is on.

Every tool carries MCP annotations that say whether it only reads, spends, or can remove something, so a client can ask before the risky ones. [`server.json`](server.json) describes the hosted server for the official MCP Registry.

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
scripts/          self-host deploy (selfhost.mjs), and set-plan.sh for the hosted app
skills/           the agent skill
tests/            node:test suites
custom-worker.ts  Worker entry: the gate and the cron handler
```

Stack: Next.js 16 (App Router) on Cloudflare Workers via `@opennextjs/cloudflare`, D1, Better Auth, Tailwind v4, MapLibre with OpenFreeMap tiles, and the MCP TypeScript SDK.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains the setup and checks, and [SECURITY.md](SECURITY.md) explains how to report a vulnerability privately.

## License

[AGPL-3.0](LICENSE). Copyright (c) 2026 Bold Slate LLC. You can use, change and self-host HeatmapSEO for free. If you run a changed version as a service for other people, you must share your changes under the same license. Third-party code is credited in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
