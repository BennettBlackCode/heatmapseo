# Security

## Reporting a vulnerability

Please report security issues privately, not in a public issue or discussion. Use GitHub's private vulnerability reporting: open the [Security tab](https://github.com/BennettBlackCode/heatmapseo/security) and choose **Report a vulnerability**, or go straight to [the form](https://github.com/BennettBlackCode/heatmapseo/security/advisories/new).

Include what you found, how to reproduce it and what an attacker could do with it. We'll reply within a few days and keep you posted until it's fixed. If you'd like credit in the advisory, say so in the report.

## Scope

This covers the code in this repository and the hosted app at app.heatmapseo.com. Problems in a self-hosted install that come from its own settings, such as a leaked secret, belong to whoever runs that install. Please don't run automated scanners against the hosted app or access data that isn't yours.

## Supported versions

Fixes go into `main`. Self-hosts get them by pulling and running `pnpm run selfhost` again.
