# Contributing

Start with the Node version in [.nvmrc](.nvmrc), `npm ci` and `npm run dev:fake`. Keep real shop records, credentials and private links out of reports, examples and tests.

1. Reproduce the issue in the sample shop. Add a focused test under `tests/` that fails before the fix.
2. For new pages, follow [the customization guide](docs/customize.md). Include loading, empty, permission denial and error states. Use a second page of results to check list navigation.
3. Keep changes small. Avoid widening the default action list. Update fake responses and user instructions when a contract changes.
4. Run `npm run check` for type checking, lint, dependency resolution, tests and build. CI runs these checks on Node 22.22.2 and 24.15.0. For changes to the pinned API or hand-written response types run `npm run gen:context` and include regenerated files.
5. Open a pull request with what changed, how to try it and what you verified. Use made-up data in images.

Report security issues [privately](SECURITY.md).
