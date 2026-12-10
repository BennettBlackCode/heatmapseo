-- Accounts and workspaces (HeatmapSEO).
--
-- 1. Better Auth's tables (user, session, account, verification) and its organization
--    plugin's (organization, member, invitation), as `better-auth` 1.7 generates them for
--    SQLite. Dates are ISO-8601 text. An organization is a workspace; two columns are ours:
--      plan        'free' | 'lifetime'  (lib/server/entitlements.ts)
--      scans_used  free scans taken so far; never goes down when a scan is deleted
--
-- 2. Every customer-data table gets `org_id`, the workspace it belongs to, and every
--    query filters on it. Tables whose keys must now be unique per workspace (settings,
--    spend, clients, schedules) are rebuilt with the workspace in the key.
--
-- 3. Everything stored before accounts existed goes to one workspace, id 'legacy', made
--    here on the Lifetime plan with no members. An admin (ADMIN_EMAILS) claims it once,
--    from /admin, and becomes its owner (lib/server/tenant.ts claimLegacy).

CREATE TABLE IF NOT EXISTS "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade, "activeOrganizationId" text);
CREATE TABLE IF NOT EXISTS "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
CREATE TABLE IF NOT EXISTS "organization" ("id" text not null primary key, "name" text not null, "slug" text not null unique, "logo" text, "createdAt" date not null, "metadata" text,
  "plan" text not null default 'free', "scans_used" integer not null default 0);
CREATE TABLE IF NOT EXISTS "member" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "userId" text not null references "user" ("id") on delete cascade, "role" text not null, "createdAt" date not null);
CREATE TABLE IF NOT EXISTS "invitation" ("id" text not null primary key, "organizationId" text not null references "organization" ("id") on delete cascade, "email" text not null, "role" text, "status" text not null, "expiresAt" date not null, "createdAt" date not null, "inviterId" text not null references "user" ("id") on delete cascade);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
CREATE INDEX IF NOT EXISTS "member_organizationId_idx" ON "member" ("organizationId");
CREATE INDEX IF NOT EXISTS "member_userId_idx" ON "member" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "member_org_user" ON "member" ("organizationId", "userId");
CREATE INDEX IF NOT EXISTS "invitation_organizationId_idx" ON "invitation" ("organizationId");
CREATE INDEX IF NOT EXISTS "invitation_email_idx" ON "invitation" ("email");

-- The workspace that owns everything stored before accounts.
INSERT OR IGNORE INTO organization (id, name, slug, "createdAt", plan, scans_used)
  VALUES ('legacy', 'My workspace', 'legacy', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'lifetime', 0);

-- ───────────── org_id on tables that keep their keys ─────────────
-- Added nullable, then filled. A row written without a workspace stays NULL, and so is
-- seen by no workspace, rather than landing in someone else's.

ALTER TABLE scans ADD COLUMN org_id TEXT;
UPDATE scans SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS scans_org ON scans (org_id, created_at DESC);

ALTER TABLE scan_tasks ADD COLUMN org_id TEXT;
UPDATE scan_tasks SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS scan_tasks_org ON scan_tasks (org_id, state);

ALTER TABLE gbp_audits ADD COLUMN org_id TEXT;
UPDATE gbp_audits SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS gbp_audits_org ON gbp_audits (org_id, created_at DESC);

ALTER TABLE ai_runs ADD COLUMN org_id TEXT;
UPDATE ai_runs SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS ai_runs_org ON ai_runs (org_id, created_at DESC);

ALTER TABLE citation_runs ADD COLUMN org_id TEXT;
UPDATE citation_runs SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS citation_runs_org ON citation_runs (org_id, created_at DESC);

ALTER TABLE review_runs ADD COLUMN org_id TEXT;
UPDATE review_runs SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS review_runs_org ON review_runs (org_id, created_at DESC);

ALTER TABLE prospects ADD COLUMN org_id TEXT;
UPDATE prospects SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS prospects_org ON prospects (org_id, created_at DESC);

-- MCP keys act as the workspace that made them.
ALTER TABLE api_keys ADD COLUMN org_id TEXT;
UPDATE api_keys SET org_id = 'legacy';
CREATE INDEX IF NOT EXISTS api_keys_org ON api_keys (org_id, created_at DESC);

-- ───────────── Tables rebuilt with the workspace in their key ─────────────

-- Settings: one set per workspace.
CREATE TABLE settings_v2 (
  org_id     TEXT NOT NULL,
  key        TEXT NOT NULL,
  value      TEXT NOT NULL,
  secret     INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, key)
);
INSERT INTO settings_v2 (org_id, key, value, secret, updated_at) SELECT 'legacy', key, value, secret, updated_at FROM settings;
DROP TABLE settings;
ALTER TABLE settings_v2 RENAME TO settings;

-- Spend ledger: lookups share one row per workspace per month.
CREATE TABLE spend_v2 (
  org_id TEXT NOT NULL,
  tool   TEXT NOT NULL,
  ref    TEXT NOT NULL,
  at     INTEGER NOT NULL,
  usd    REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, tool, ref)
);
INSERT INTO spend_v2 (org_id, tool, ref, at, usd) SELECT 'legacy', tool, ref, at, usd FROM spend;
DROP TABLE spend;
ALTER TABLE spend_v2 RENAME TO spend;
CREATE INDEX IF NOT EXISTS spend_org_at ON spend (org_id, at);

-- Clients: the same business may be a client of two workspaces.
CREATE TABLE clients_v2 (
  org_id     TEXT NOT NULL,
  id         TEXT NOT NULL,
  business   TEXT NOT NULL,
  name       TEXT NOT NULL,
  label      TEXT,
  note       TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
INSERT INTO clients_v2 (org_id, id, business, name, label, note, created_at, updated_at) SELECT 'legacy', id, business, name, label, note, created_at, updated_at FROM clients;
DROP TABLE clients;
ALTER TABLE clients_v2 RENAME TO clients;
CREATE INDEX IF NOT EXISTS clients_org_name ON clients (org_id, name COLLATE NOCASE);

-- Schedules: one rule per business + keyword per workspace.
CREATE TABLE schedules_v2 (
  id           TEXT PRIMARY KEY,
  org_id       TEXT NOT NULL,
  business_key TEXT NOT NULL,
  keyword      TEXT NOT NULL,
  business     TEXT NOT NULL,
  grid         TEXT NOT NULL,
  depth        INTEGER NOT NULL,
  zoom         INTEGER NOT NULL,
  rule         TEXT NOT NULL,
  tz           TEXT NOT NULL,
  next_run_at  INTEGER NOT NULL,
  active       INTEGER NOT NULL DEFAULT 1,
  last_scan_id TEXT,
  last_run_at  INTEGER,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  sources      TEXT NOT NULL DEFAULT '["maps"]',
  device       TEXT NOT NULL DEFAULT 'desktop',
  UNIQUE (org_id, business_key, keyword)
);
INSERT INTO schedules_v2 (id, org_id, business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, active, last_scan_id, last_run_at, created_at, updated_at, sources, device)
  SELECT id, 'legacy', business_key, keyword, business, grid, depth, zoom, rule, tz, next_run_at, active, last_scan_id, last_run_at, created_at, updated_at, sources, device FROM schedules;
DROP TABLE schedules;
ALTER TABLE schedules_v2 RENAME TO schedules;
CREATE INDEX IF NOT EXISTS schedules_due ON schedules (active, next_run_at);
CREATE INDEX IF NOT EXISTS schedules_org ON schedules (org_id, created_at DESC);
