<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working on HeatmapSEO

HeatmapSEO is a Next.js 16 app that runs on Cloudflare Workers (through `@opennextjs/cloudflare`) with a D1 database. The README says what it does. This file tells a coding agent how to run it locally and how to deploy it to someone's own Cloudflare account.

## Ground rules

- `wrangler.jsonc` is the config of the hosted app at app.heatmapseo.com (Worker `heatmapseo`, route `app.heatmapseo.com`, D1 database `openlocal`). Don't edit it for a self-host and don't deploy it: `pnpm run deploy` deploys exactly that file.
- A self-host gets its own config, `wrangler.selfhost.jsonc`, written by `pnpm run selfhost`. Pass `--config wrangler.selfhost.jsonc` to every wrangler command that touches a self-host.
- Don't run `wrangler deploy` by hand. In this project it hands off to `opennextjs-cloudflare deploy`, which ships whatever was built last.
- Never print, paste or commit secrets. `.dev.vars` and `wrangler.selfhost.jsonc` are git-ignored.

## Local development

You need Node 22.18 or newer (`.nvmrc`) and pnpm 10. No Cloudflare account and no API keys are needed.

```bash
pnpm install
cp .dev.vars.example .dev.vars
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .dev.vars
echo "HEATMAPSEO_SECRET=$(openssl rand -base64 32)" >> .dev.vars
npx wrangler d1 migrations apply DB --local
pnpm dev
```

- Sign up at http://localhost:3000/sign-up. No email is sent: the confirmation link is printed in the `pnpm dev` output.
- Locally there are no plans, so every workspace has every tool with no limits. `.dev.vars.example` sets `HEATMAPSEO_HOSTED=false` to turn off the hosted app's marker in `wrangler.jsonc`. To work on the hosted app's plans, remove that line.
- With no DataForSEO key, every scan runs on built-in demo data, and any business name typed in the picker gets sample results.
- Before you commit, run `pnpm lint && pnpm typecheck && pnpm test`. The tests use Node's test runner and its built-in SQLite, with no network.
- Schema changes go in a new numbered file in `migrations/`. Never edit a migration that has been applied.

## Deploy to the user's Cloudflare account

1. Ask the user which email they'll sign up with. It becomes the admin (`--admin`). Also ask whether they want a custom domain (`--domain`, a zone in the same Cloudflare account) or real email (`--email-from`, a domain already onboarded to Cloudflare Email Service). Both are optional.
2. Check the login with `npx wrangler whoami`. If they aren't logged in, ask them to run `npx wrangler login` themselves, because it opens a browser. In Claude Code they can type `! npx wrangler login`. A token works too: set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. If the login has more than one account, ask which one and pass `--account <id>`.
3. Preview with `pnpm run selfhost --dry-run --admin <email>`. It prints the config it would write and changes nothing. Without `--name`, each first run picks a random name like `heatmapseo-k3x9`, so pass the same `--name` to both commands if the user wants a particular one.
4. Deploy with `pnpm run selfhost --admin <email>`. On a first install it stops if the account already has a Worker or D1 database with that name. If it does, ask the user for another name, and never delete, rename or deploy over the existing one. The script creates the D1 database, writes `wrangler.selfhost.jsonc` (workers.dev and no custom routes unless `--domain` is given), applies the migrations, builds, deploys, and sets `BETTER_AUTH_SECRET` and `HEATMAPSEO_SECRET` to random values. It ends with the app's URL. It's safe to run again: it reuses the database, never changes a secret that is set, and redeploys. Re-runs find the install through `wrangler.selfhost.jsonc`, so keep that file. If a run stops partway (Cloudflare's API sometimes times out), run the same command again. It picks up where it left off. Until a run finishes, its options (`--admin` included) are kept in `.selfhost-run.json`, so a plain re-run keeps them too.
5. Without `--email-from`, nothing is emailed and the sign-up confirmation link goes to the Worker's log. Start `npx wrangler tail --config wrangler.selfhost.jsonc` in the background, have the user sign up at `<url>/sign-up`, then give them the `verify-email` link from the log.
6. There's nothing to unlock. A self-host has no billing, so it has no plans and every workspace has every feature.
7. Optional real data: `npx wrangler secret put DATAFORSEO_LOGIN --config wrangler.selfhost.jsonc`, then the same for `DATAFORSEO_PASSWORD`. Each workspace can also save its own key in Settings.

To update a self-host later, run `git pull && pnpm install && pnpm run selfhost`. New migrations are applied before the new code goes out.

### What a self-host can leave out

Every integration the hosted app uses switches itself off when its settings are missing, and `pnpm run selfhost` leaves them all out.

| Integration | Turned on by | Without it |
|---|---|---|
| Billing (Stripe) | `STRIPE_SECRET_KEY` and `STRIPE_PRICE_PRO` | There are no plans. Every workspace has every tool with no limits, and nothing about plans or billing is shown. `scripts/set-plan.sh` is for the hosted app only. Never set `HEATMAPSEO_HOSTED` on a self-host: it marks the hosted app, where plans always apply. The script leaves it out. |
| Support chat (Chatwoot) | `CHATWOOT_URL`, `CHATWOOT_WEBSITE_TOKEN` and `CHATWOOT_HMAC_TOKEN` | There's no chat bubble, and no chat script is loaded. |
| Sign-up counts (Google Analytics) | `GOOGLE_ANALYTICS_ID` | No analytics script is loaded anywhere. With it, only the sign-up pages load one. |
| Custom portal domains (Cloudflare for SaaS) | `CF_SAAS_TOKEN`, `CF_SAAS_ZONE_ID`, `CF_SAAS_CNAME_TARGET` and `CF_SAAS_WORKER` | The domain card and the MCP portal domain tools are hidden, and every host serves the whole app. With them set, a self-host's workspaces can add a domain without the hosted app's paid add-on. |
| Email (Cloudflare Email Service) | the `send_email` binding `EMAIL` | Mail is written to the log with its link, for `wrangler tail`. |
| DataForSEO | `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD`, or a key saved in Settings | Scans run on demo data. |
| Marketing site access | `SITE_ORIGINS` | No other origin can call the app. |
| Admins | `ADMIN_EMAILS` | Nobody can open /admin. |
| Privacy policy and terms | billing being set up, because they are the hosted app's pages | `/privacy` and `/terms` answer 404. |

### Pitfalls

- **The wrong config.** Without `--config wrangler.selfhost.jsonc`, wrangler reads `wrangler.jsonc` and acts on the hosted app's Worker and database, which fails in any other account.
- **`HEATMAPSEO_SECRET` must never change.** It seals the provider keys that workspaces save. If it changes, those keys can't be opened and have to be entered again. The script only sets it when it's missing.
- **No workers.dev subdomain yet.** A new Cloudflare account may not have one, and then the first deploy fails. Open Workers & Pages in the Cloudflare dashboard once to pick one, then run the script again.
- **`BETTER_AUTH_URL` must be the address people use.** The script sets it to the workers.dev URL, or to `https://<domain>` with `--domain`. To move to a domain later, run `pnpm run selfhost --domain <host>`.
- **Anyone can sign up.** Put a password in front of everything except share links and `/mcp` with `npx wrangler secret put SITE_PASSWORD --config wrangler.selfhost.jsonc`.
- **Workers Paid is needed.** The account needs the Workers Paid plan ($5/mo), because the Worker is bigger than the Free plan's 3 MB limit and drawing a heatmap image takes more CPU time than Free allows. The cron runs every 2 minutes, and one tick may make 40 calls by default. Raise that with `"SCHEDULER_SUBREQUESTS": "1000"` under `vars`.
- **Settings and secrets.** Plain settings go under `vars` in `wrangler.selfhost.jsonc` and survive the next run of the script. Secrets go in with `npx wrangler secret put NAME --config wrangler.selfhost.jsonc`. A name can't be both a var and a secret. README → Configuration lists every setting.

## Where things live

- `custom-worker.ts`: the Worker entry. It runs the access gate (`lib/server/gate.ts`) and the cron (`lib/server/scheduler.ts`, `lib/server/lifecycle.ts`).
- `lib/server/entitlements.ts`: what each plan may do. Routes, the MCP server, the scheduler and the UI all ask here. Where plans don't apply (`plansOn` in `lib/server/billing-env.ts`), every workspace reads as `selfhost`, which has everything (`loadOrg` in `lib/server/tenant.ts`).
- `lib/server/workspace.ts`: the signed-in workspace. Every query is scoped to its `org_id`.
- `tools/`: one folder per tool (geo-grid, GBP audit, AI visibility, citations, reviews, prospects), each with a mock provider for demo data.
- `app/mcp` and `lib/server/mcp/`: the MCP server. A new tool must say what it does to the world (`Effects` in `lib/server/mcp/tool.ts`): a tool that writes or spends gets no defaults for destructive, idempotent and open world. A request with no credentials at all gets only the handshake and the lists (`KEYLESS_METHODS` in `lib/server/mcp/server.ts`), answered with no workspace and no database, and everything else needs a key.
- `lib/server/oauth.ts`: signing in to `/mcp` with OAuth (Claude, ChatGPT). Better Auth's OAuth provider plugin is the authorization server, configured in `lib/server/auth.ts`. `/connect` is the consent page, and discovery is under `app/.well-known`. A token belongs to one person in one workspace and is checked in D1 on every call, so disconnecting the app or removing the person ends it at once. The token's audience is `BETTER_AUTH_URL` + `/mcp`, so OAuth works only at that address. API keys work at any.
- `tools/geogrid/heatmap-image.ts` and `lib/server/heatmap-png.ts`: a scan's heatmap as a PNG, drawn in the Worker with next/og (satori and resvg) in Inter Tight from `public/fonts/heatmap`. It's served at `/share/<token>/heatmap.png` (public, noindex, the share link's branding) and `/api/geogrid/scans/<id>/heatmap.png` (a session or an API key), and MCP's `get_scan` attaches it as image content. A finished scan's PNG is kept in the Cache API under its id and `HEATMAP_RENDER_VERSION`. Raise that version when the drawing changes, so cached images are drawn again.
- `server.json`: the hosted server's MCP Registry listing. Its version, title, description and icon match `SERVER_INFO` in `lib/server/mcp/server.ts` and the version in `package.json`, and `tests/mcp.test.ts` fails if they drift.
- `scripts/selfhost.mjs` and `scripts/selfhost-config.mjs`: the self-host deploy. `tests/selfhost.test.ts` checks that a self-host never inherits the hosted app's names, ids or vars. If you add a binding to `wrangler.jsonc`, teach `selfhostConfig()` about it.
