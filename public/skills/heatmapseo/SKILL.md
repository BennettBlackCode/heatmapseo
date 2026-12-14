---
name: heatmapseo
description: "Run local SEO audits with HeatmapSEO's MCP tools: Google Maps rank tracking on a geo-grid and Google Business Profile audits against competitors. Use when asked how a business ranks on Google Maps or in the local pack, where its visibility drops off, who outranks it, how its Business Profile compares, or to set up recurring rank tracking."
---

<!-- Structure adapted from OpenSEO's local-seo skill (https://github.com/every-app/open-seo), Copyright (c) 2026 Ben Senescu, MIT License. See THIRD_PARTY_NOTICES.md. -->

# HeatmapSEO: local SEO audits

## Goal

Work out why a business does or doesn't show up on Google Maps near its customers, and what to fix first, using the HeatmapSEO MCP server.

Needs the `heatmapseo` MCP server connected (HeatmapSEO → Settings → API keys). If its tools aren't available, say so and stop.

## Money rules

Every `run_*` tool spends the owner's DataForSEO credit. These rules are not optional.

1. **Estimate first.** Call the matching `estimate_*` tool with the exact input you intend to run.
2. **State the cost in dollars and wait for a yes.** "A 7×7 scan for 2 keywords is 98 searches, about $0.06. Run it?" Skip the question only when the user already gave a budget that covers it.
3. **Pass what was agreed as `maxCostUsd`.** If a run is refused for being over it, go back to the user. Never raise `maxCostUsd` yourself, and never split a run to get under a ceiling.
4. **Don't buy twice.** Check `list_scans` and `list_gbp_audits` first. A scan from the last week or two usually answers the question.
5. **Respect the monthly cap.** A "Monthly spend cap reached" refusal is final for you: report it and what it blocked. `get_budget` shows the month's spend, the cap and the DataForSEO balance.
6. A failed or refused call is never retried automatically. Paid calls that fail may still have been billed.

Rough prices: a scan is $0.0006 per point per keyword (7×7 = $0.03, 11×11 = $0.07); an audit against 3 competitors is about $0.09; `find_business` is about $0.002. On demo data everything is $0 and results are samples: say so plainly and don't present them as real rankings.

## Required inputs

- The business: name plus city, or better a Google Maps link or Place ID.
- One to three keywords customers actually search ("plumber", "emergency plumber"), not the brand name.
- The service area, roughly: how far customers come from. It sets the grid.

Ask for what is missing in one question. Don't ask for coordinates: `find_business` returns them.

## Tools

| Tool | Cost | Use |
|---|---|---|
| `find_business` | ~$0.002 | Listing lookup. Returns the `business` object every other tool takes. |
| `get_budget` | free | Month's spend, cap, balance. |
| `estimate_geogrid` / `run_geogrid` | free / paid | Rank at every point of a grid, per keyword. Queued: results in 3 to 8 minutes. |
| `list_scans` / `get_scan` | free | Past scans; one scan's heatmap image, summary, competitors and change since last time. |
| `schedule_scan` / `list_scan_schedules` / `update_scan_schedule` | free now, commits spend | Repeat a scan daily, weekly or monthly; pause, resume, stop. |
| `estimate_gbp_audit` / `run_gbp_audit` | free / paid | Profile scored 0 to 100 against competitors, with fixes. 20 to 60 seconds. |
| `list_gbp_audits` / `get_gbp_audit` | free | Past audits. |
| `list_clients` / `get_client` | free | The agency's clients, their latest numbers and portal links. |
| `add_client` / `update_client` | free | Add a business as a client (its portal turns on), change its label or note. |
| `get_client_portal` / `update_client_portal` | free | Read or change what a client's portal shows, turn it on or off, or give it a new link. |
| `get_portal_domain` / `set_portal_domain` / `remove_portal_domain` | free (needs the $20/mo add-on) | The agency's own domain for every client portal, one per workspace. |

## Workflow

1. **Find the business.** `find_business`. With several matches (chains, similar names), show name and address and confirm. Pass the chosen object unchanged as `business` from then on, `id` and `placeId` included: scans are grouped and the listing is recognised by them. A grid centred on the wrong listing is wasted money.
2. **Look at what exists.** `list_scans` filtered by the business name, and `list_gbp_audits`.
3. **Size the grid.** The grid should cover where customers are, not the whole metro.
   - Storefront, dense city: 7×7 at 0.5 mi.
   - Service-area business (plumber, roofer): 7×7 at 1 to 2 mi. This is the default first scan.
   - Go to 9×9 or larger only when the first scan shows the business ranking to the edge. Cost grows with the square of the size.
   - `depth` 20 unless the user cares about positions below 20.
4. **Estimate, state the cost, run.** `estimate_geogrid` → tell the user → `run_geogrid` with `maxCostUsd`.
5. **Wait, then read.** Scans are queued. Wait about three minutes, then `get_scan`. If it says "still collecting", wait two more minutes and call again; don't poll faster than once a minute. Do other free work meanwhile (step 6's estimate).
6. **Audit the profile** when the question is "why", not just "where": `estimate_gbp_audit` → cost → `run_gbp_audit`. Pass the top two or three competitors from `get_scan` as `competitors` (name and placeId): they are the listings this business actually has to beat, and it saves the competitor search.
7. **Offer tracking** if the user wants to see change over time: `schedule_scan` on the scan just made, weekly, at the same time of day as the first scan. State the cost per run and per month first.

## Clients and their portals

Every client has a portal: a live report page that always shows their newest scans. `add_client` (with the object from `find_business`) adds the client and turns its portal on; `portal.url` in the answer is the link to send them. `update_client_portal` switches sections (heatmaps, trend, audit, reviews, citations, ai, rivals), hides keywords, and turns past scans or the PDF button on or off. Only pass `newLink: true` when the user asks: the old link stops working.

With the White-label portal add-on ($20/mo, added by the workspace owner in Settings → Billing), every portal can live on the agency's own domain: `set_portal_domain` with a subdomain they own (reports.theiragency.com). Tell the user the CNAME record from the answer; it goes live a few minutes after they add it (`get_portal_domain` shows the status), and from then on every `portal.url` is on that domain.

The same is available over REST with the same API key (`Authorization: Bearer hs_…`): `GET/POST /api/clients`, `GET/PATCH/DELETE /api/clients/{id}`, `GET/PATCH /api/clients/{id}/portal`, and `GET/PUT/DELETE /api/portal-domain` (`{ "hostname": "reports.theiragency.com" }`).

## Reading a scan

`get_scan` gives the heatmap as an image (north up, with the rank in each point's pin), the average rank, top-3 share, the weakest directions and the top competitors.

- **Average rank** counts "not found" as depth + 1 (21 at depth 20), so a few missing points move it a lot. Quote it with the found share.
- **Top 3** is the share of points where the business is in the map pack. This is the number that maps to calls.
- **Rank falling with distance from the pin is normal** (proximity). It is a finding only when a competitor holds its rank over the same distance.
- **Missing at or next to its own address** is not proximity. Suspect the listing: wrong primary category, a suspension, a pin in the wrong place, or the keyword not matching the category.
- **One weak direction** usually means a strong competitor based there. Name it from the competitor list.
- **A competitor with a worse rating but better rank** usually wins on category match, review count or proximity. The audit tells you which.
- A point marked `x` failed (not the same as not found). `–` means searched and not in the top `depth`.
- Compare scans only when they share grid and keyword, and ideally time of day: Google ranks a closed business lower.

## Reading an audit

`run_gbp_audit` returns a 0 to 100 score, the competitors' scores and a fix list ordered by score points.

- Lead with the top two or three fixes. Category and claim problems outrank everything else; review count and review velocity come next; posts and Q&A matter only once the basics match the competitors.
- Each fix says what the competitors have. Turn it into a target: "They average 600 reviews; you have 202."
- Never recommend review gating, buying reviews or stuffing keywords into the business name.

## Output

Keep it short and lead with the answer.

1. **Verdict.** One or two sentences: where the business stands and the one thing to fix. "Top 3 at 17 of 49 points for 'plumber'. Strong within a mile, gone to the south-east, where Canyon Rooter holds #1."
2. **Numbers.** Average rank, top-3 share, found share, per keyword. Show the heatmap: `get_scan` gives its image link, and a public one while the scan's share link is on.
3. **Who wins where.** Top competitors and the direction each owns.
4. **Fixes.** At most three, each with the fact behind it and the exact change to make in the Business Profile.
5. **Cost and links.** What this run cost, and the scan and audit links the tools returned.

Say what you didn't check. If results are demo data, say so in the first line.
