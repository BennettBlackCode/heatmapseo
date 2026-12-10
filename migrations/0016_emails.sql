-- Lifecycle and report emails (lib/server/lifecycle.ts).
--
-- email_sends   one row per email that went out, keyed so it can't go out twice:
--               "welcome:<user>", "low:<org>:2026-12", "weekly:<user>:<org>:2026-12-14"…
--               The row is written before the send and removed if the send fails.
-- email_prefs   per person, per workspace: the weekly client update (on, which day)
--               and the person's timezone, so it lands in the morning.
-- email_optouts per person: kinds of email they turned off ("tips": the product tips
--               a new Free account gets). Account and billing email can't be turned off.
CREATE TABLE IF NOT EXISTS email_sends (
  key     TEXT PRIMARY KEY,
  kind    TEXT NOT NULL,
  user_id TEXT,
  org_id  TEXT,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS email_sends_user ON email_sends (user_id, sent_at);

CREATE TABLE IF NOT EXISTS email_prefs (
  user_id    TEXT NOT NULL,
  org_id     TEXT NOT NULL,
  weekly     INTEGER NOT NULL DEFAULT 1,
  weekly_day INTEGER NOT NULL DEFAULT 1,
  tz         TEXT,
  PRIMARY KEY (user_id, org_id)
);

CREATE TABLE IF NOT EXISTS email_optouts (
  user_id TEXT NOT NULL,
  kind    TEXT NOT NULL,
  at      TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
);
