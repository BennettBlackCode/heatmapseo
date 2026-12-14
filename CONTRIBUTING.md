# Contributing to HeatmapSEO

Thanks for helping. Bug reports, fixes, docs and new local SEO tools are all welcome.

## Set up

Follow the [Quickstart](README.md#quickstart). It runs the whole app on your machine with demo data, so you don't need a Cloudflare account or any API keys. [AGENTS.md](AGENTS.md) has more detail on how the code is laid out, and coding agents read it too.

## Checks

Run these before you open a pull request. CI runs the same three on every pull request.

```bash
pnpm lint
pnpm typecheck
pnpm test
```

The tests use Node's built-in test runner and SQLite, so they need Node 22.18 or newer but no network or database. Each suite in `tests/` covers one area. Add or extend a test when you change how something behaves.

## Pull requests

- Keep each pull request to one change, and say why it's needed. Link the issue if there is one.
- For a UI change, add a screenshot or a short clip.
- Schema changes go in a new numbered file in `migrations/`. Don't edit a migration that's already in `main`.
- Every query must stay scoped to the signed-in workspace (`org_id`). Plan limits live in `lib/server/entitlements.ts`.
- Ask in an issue before adding a runtime dependency. The Worker has a size limit, and the app avoids SDKs where `fetch` will do.
- New integrations must stay off until their settings are added, so a self-host never needs them.
- Never commit secrets, `.dev.vars` or `wrangler.selfhost.jsonc`.

For a bigger change, open an issue or a [discussion](https://github.com/BennettBlackCode/heatmapseo/discussions) first, so we can agree on the approach before you build it.

## License

HeatmapSEO is licensed under the [AGPL-3.0](LICENSE). By contributing, you agree that your contribution is licensed under the same terms.
