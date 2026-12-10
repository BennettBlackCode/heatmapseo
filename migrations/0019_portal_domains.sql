-- White-label portal add-on: one custom domain per workspace (lib/server/portal-domains.ts).
--   organization.portal_domain_addon  1 while the $20/mo add-on is paid (kept in step by the Stripe webhook)
--   portal_domains                    the workspace's domain and its Cloudflare for SaaS state:
--     hostname        e.g. reports.agency.com; the portal is https://<hostname>/<client link>
--     cf_hostname_id  the custom hostname in the heatmapseo.com zone
--     cf_route_id     the Worker route <hostname>/* that sends it to this app
--     status          pending (waiting for DNS and SSL), active, or error
ALTER TABLE organization ADD COLUMN portal_domain_addon INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS portal_domains (
  org_id          TEXT PRIMARY KEY,
  hostname        TEXT NOT NULL UNIQUE,
  cf_hostname_id  TEXT,
  cf_route_id     TEXT,
  status          TEXT NOT NULL DEFAULT 'pending',
  detail          TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
