#!/usr/bin/env bash
# Set a workspace's plan from the command line (testing, until checkout exists).
#
#   scripts/set-plan.sh <owner-email> <free|pro|lifetime> [--local|--remote]
#
# Finds the workspaces that email owns and sets their plan. Uses wrangler d1 execute
# against the database (binding DB); --local (default) is the dev database.
set -euo pipefail
email="${1:?owner email}"
plan="${2:?free, pro or lifetime}"
where="${3:---local}"
case "$plan" in free|pro|lifetime) ;; *) echo "plan must be free, pro or lifetime" >&2; exit 1 ;; esac
case "$email" in *"'"*) echo "bad email" >&2; exit 1 ;; esac
sql="UPDATE organization SET plan = '$plan' WHERE id IN (SELECT m.\"organizationId\" FROM member m JOIN \"user\" u ON u.id = m.\"userId\" WHERE lower(u.email) = lower('$email') AND m.role LIKE '%owner%'); SELECT o.id, o.name, o.plan FROM organization o JOIN member m ON m.\"organizationId\" = o.id JOIN \"user\" u ON u.id = m.\"userId\" WHERE lower(u.email) = lower('$email');"
exec npx wrangler d1 execute DB "$where" --command "$sql"
