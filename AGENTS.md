# RoveKit

Local React + TypeScript app. Use npm, the lockfile, strict types and Prettier.
Keep portable data in `src/core/model.ts`, portable operations in `src/core`,
IndexedDB and browser file access outside core, and React in `src/ui`.
The v1 schema, independent Node reader and synthetic fixtures form the public contract.

- Keep raw history private. Only explicit, eligible selections enter Markdown.
  Treat imports as inert text. Never fetch, execute, log or render their markup.
- Restore into a new local key after full validation. Preserve portable IDs.
  Check serialized size before each write. Never merge by title.
- Use synthetic inputs only. Keep personal files and browser captures out of git.
- Run `npm ci`, `npm test`, `npm run typecheck`, `npm run build` and
  `npm run test:e2e` (requires `npx playwright install chromium`).
  Use `npm run format:check`.
- Keep commits atomic. Use `type(scope): imperative summary` with `feat`, `fix`
  or `docs`. Always name the affected area, issue or context in the scope,
  e.g. `fix(restore): preserve decision sources`. Never leave the scope empty.
- No publishing, remote pushes or outbound services without approval.
