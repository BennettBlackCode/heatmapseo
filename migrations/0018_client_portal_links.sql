-- Client portals are on by default: every existing client without a link gets one.
-- 32 hex characters (128 random bits), the shape SHARE_TOKEN accepts.
INSERT OR IGNORE INTO business_shares (org_id, business_key, share_token, created_at)
SELECT c.org_id, c.id, lower(hex(randomblob(16))), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM clients c
WHERE NOT EXISTS (SELECT 1 FROM business_shares s WHERE s.org_id = c.org_id AND s.business_key = c.id);
