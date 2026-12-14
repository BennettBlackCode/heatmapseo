#!/usr/bin/env bash
# Set a workspace's plan from the command line. For the hosted app only: an install without billing
# (no Stripe settings) has no plans, and every workspace on it has every feature whatever is stored.
#
#   scripts/set-plan.sh <owner-email> <free|pro|lifetime> [--local|--remote] [more wrangler flags]
#
# Finds the workspaces that email owns and sets their plan, with wrangler d1 execute against the
# database (binding DB). --local (the default) is the dev database. With --remote, a self-host's
# wrangler.selfhost.jsonc (written by `pnpm run selfhost`) is used when it exists; pass
# --config <file> to pick another config.
set -euo pipefail
email="${1:?owner email}"
plan="${2:?free, pro or lifetime}"
where="${3:---local}"
case "$plan" in free|pro|lifetime) ;; *) echo "plan must be free, pro or lifetime" >&2; exit 1 ;; esac
case "$where" in --local|--remote) ;; *) echo "the third argument must be --local or --remote" >&2; exit 1 ;; esac
case "$email" in *"'"*) echo "bad email" >&2; exit 1 ;; esac
shift $(( $# < 3 ? $# : 3 ))
extra=("$@")
selfhost="$(cd "$(dirname "$0")/.." && pwd)/wrangler.selfhost.jsonc"
if [[ "$where" == "--remote" && -f "$selfhost" && ! " ${extra[*]-} " =~ \ (--config|-c)[\ =] ]]; then
  echo "Using $selfhost" >&2
  extra+=(--config "$selfhost")
fi
sql="UPDATE organization SET plan = '$plan' WHERE id IN (SELECT m.\"organizationId\" FROM member m JOIN \"user\" u ON u.id = m.\"userId\" WHERE lower(u.email) = lower('$email') AND m.role LIKE '%owner%'); SELECT o.id, o.name, o.plan FROM organization o JOIN member m ON m.\"organizationId\" = o.id JOIN \"user\" u ON u.id = m.\"userId\" WHERE lower(u.email) = lower('$email');"
exec npx wrangler d1 execute DB "$where" --command "$sql" ${extra[@]+"${extra[@]}"}
