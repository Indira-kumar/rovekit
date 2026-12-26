# Contributing to RoveKit

Use invented data, including in bug reports. Keep private exports, backups,
screenshots, logs and tokens outside the repository. For a privacy or integrity
problem, follow [the security guide](SECURITY.md).

## Get oriented

Use Node.js 24 and npm. Run `npm ci` and `npm run dev`, then try
[Orchard](README.md#two-minute-demo). The
[starter tasks](docs/contributor-tasks.md) each include a tiny test case.

- `src/core/model.ts` describes portable data. `workspace.ts` changes it.
  `claude.ts` builds views from raw records. [Adding an importer](docs/claude.md#extending-imports)
  starts with a fixture and an adapter test.
- `report.ts` determines eligibility and explains each item. `markdown.ts`
  writes only approved fields. Read [why the two outputs differ](docs/decisions.md).
- `backup.ts` and `bytes.ts` guard the [format](docs/format.md). Keep the
  schema, fixtures, independent reader and compatibility tests in agreement.
- `src/browser` owns file access and IndexedDB. `src/ui` owns React views,
  keyboard focus and temporary selections. The core does not depend on React.

## Check a change

Start with the smallest failing case. For instance, run
`npm test -- tests/claude.test.ts` or `npm run test:e2e -- tests/e2e/orchard.spec.ts`.
Before handing over a change, run the checks used by CI.

```sh
npm run format:check
npm test
npx playwright install chromium
npm run test:e2e
```

The browser suite includes strict typechecking and a production build. It needs
port 4187 free. Use `npm run format` to apply Prettier. Keep byte-sensitive
fixtures out of automatic formatting.

To exercise the same flow on Firefox and WebKit, run

```sh
npx playwright install firefox webkit
npm run test:e2e -- --browser=all
```

The quota simulation uses the Chromium DevTools protocol and runs only in
Chromium. The rest of the suite runs on all three engines. On a busy machine,
append `--workers=1 --timeout=120000` to the browser command to run one test
at a time with a longer timeout.

Make one change per commit. Use `type(scope): imperative summary` with `feat`,
`fix` or `docs`. The scope must identify the affected area, issue or context,
e.g. `fix(decisions): preserve the source after editing`.

Describe the user-visible effect, checks run and compatibility impact. Include a
synthetic regression test for bugs. For an interface change, also try a keyboard
and a narrow window. Avoid new runtime dependencies when a small platform API
does the job.
