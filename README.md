<img src="assets/mark.svg" width="48" height="48" alt="">

# RoveKit · Portable AI Workspaces

Pick up a project in a different AI tool. Keep the full record on your machine
and give the next session only the decisions, rules and next steps you choose.

| Action                 | What you get                                                                                                 | Where it belongs                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| **Back up workspace**  | A versioned JSON snapshot with selected chats, private notes, decisions, file references and available bytes | Private storage, for recovery                      |
| **Continue elsewhere** | A short Markdown brief you can edit, copy or download                                                        | A fresh session in ChatGPT, Codex or another model |

**Backups are unencrypted. Never paste one into an AI tool.** No account, API key,
model call or external service is needed to use RoveKit. It runs in your browser.

## Run locally

Use Node.js 24 and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Use a recent browser with IndexedDB and
Web Crypto. Choose **New workspace** to start empty or pick chats from a local file.

## Two-minute demo

1. Choose **Try an example**. Each click creates a fresh **Orchard**, a fictional
   community garden booking project. Select **View source** to see why SQLite
   replaced PostgreSQL. Close the dialog.
2. Choose **Back up workspace** → **Download private backup**. Keep this first
   copy. It records a reference to `plots.csv` and its extracted text. The file
   itself is missing.
3. Choose **Continue elsewhere** and a destination. Start with zero selections.
   Include **Project & goal**, **Current decision**, **Instructions**,
   **Next task** and **Known gap**. Open **Preview brief**. Read and edit the
   exact Markdown, then copy it or download `handoff.md`. All three destinations
   use the same text. You decide whether to give it to a new session.
4. Close the preview. On the `plots.csv` row, choose **Locate original** →
   **Download example plots.csv**. Use **Choose local file** to pick that
   [sample](public/examples/plots.csv) and **Reconnect file**. The report marks
   it **User supplied**. The gap is resolved and the brief drops to four items.
5. Download another private backup. Open the app in a fresh browser profile,
   choose **Restore backup** and restore the newer file, then the older one.
   Each opens as a separate copy with the original snapshot date. The newer
   copy has both files. The earlier one still identifies the missing inventory.

The rule in the brief is enough to write the next test. Reservations use
`[start, end)` on the same plot. A 09:00–10:00 booking frees the plot at 10:00,
so 10:00–11:00 is valid. A 09:30–10:30 booking overlaps the first by 30 minutes.

### Sample report before reconnecting

The app shows 14 rows. The table groups related rows for readability.

| Item                                    | Private backup   | Outgoing brief after step 3 | Action                    |
| --------------------------------------- | ---------------- | --------------------------- | ------------------------- |
| Project & goal, instructions, next task | Preserved        | 3 included                  | Edit                      |
| Current state                           | Preserved        | Excluded                    | Edit                      |
| SQLite decision                         | Preserved        | Included                    | View source               |
| Superseded PostgreSQL proposal          | Preserved        | Excluded                    | Inspect history           |
| Two conversations                       | Preserved        | Excluded                    | Select an excerpt         |
| `rules.md`                              | Digest match     | Excluded                    | Review extracted text     |
| `plots.csv`                             | Reference only   | Original missing            | Locate original           |
| Inventory gap                           | Preserved        | Included                    | Edit                      |
| Private note                            | Preserved        | Excluded                    | Review privately          |
| Calendar integration                    | Description only | Manual setup                | Record setup instructions |
| Provider-native memory                  | Unknown          | Unverified                  | Review manually           |

That is 11 preserved, one reference only, one description only and one unknown.
Five items are in the brief. Changing a selection rebuilds the preview. Editing an
approved item requires a fresh approval. Brief selections and draft edits last
only while the workspace is open. RoveKit cannot install history, memory or tools.

## Input and storage boundaries

- **Import** an already extracted, UTF-8 Claude `conversations.json` array up to
  **20 MiB**. Support is experimental and tested with synthetic records only.
  [Supported fields and recovery advice](docs/claude.md) · [Sample import](fixtures/claude-variant.json).
  Select conversations explicitly. Unknown fields stay in the private records.
  The picker flags duplicates and conflicting revisions within the current workspace.
- **Attach** files up to **5 MiB each**. A reference or an extract cannot prove
  which bytes were uploaded. A supplied file can match an original only if a
  previously recorded SHA-256 digest matches. A mismatch keeps the original
  listed as missing and its gap open. The replacement stays available in the
  backup. Digests cannot authenticate authors.
- **Save and restore** snapshots up to **25 MiB**, including base64 overhead.
  Each change must fit before it is saved. Keep private backups outside the
  project. Clearing site data, storage eviction or ending a private session can
  remove the local copy. Each browser profile, host and port has its own library.
  Deleting a workspace leaves downloaded copies intact.

## Recover without the app

Copy [inspect.mjs](tools/inspect.mjs) and a backup into an empty directory.
Run `node inspect.mjs your-backup.rovekit.json`. No npm packages are needed.
It prints the active decisions, next task, available files and missing references
and checks stored file sizes and digests. The app performs additional checks
before restoring. See the [v1 format](docs/format.md) and [JSON Schema](schema/workspace-v1.schema.json).

```sh
node tools/inspect.mjs fixtures/valid-v1.json
node tools/inspect.mjs fixtures/broken-v1.json
```

The first reports an offline decision, a verified `guide.txt` and missing
`waypoints.csv`. The second deliberately fails with a digest mismatch and exit code 1.

## Develop and verify

```sh
npm run format:check
npm test
npm run typecheck
npm run build
npm run preview
```

Preview serves the static build from `dist/`. Stop it with Ctrl+C when done.
For self-hosting, serve that directory on a trusted HTTPS origin or localhost.
All fonts, icons and artwork are bundled.

```sh
npx playwright install chromium
npm run test:e2e
```

The browser command typechecks, builds and serves the production app on
`127.0.0.1:4187`. Tests block external requests. On Linux, Playwright may
also need system libraries via `npx playwright install --with-deps chromium`.

[Contributing](CONTRIBUTING.md) · [Starter tasks](docs/contributor-tasks.md) ·
[Design decisions](docs/decisions.md) · [Security](SECURITY.md)

## License

The code, schema and original synthetic fixtures are covered by
[Apache-2.0](LICENSE). Your data is outside this license. Bundled third-party
components retain their [own licenses](public/THIRD-PARTY-NOTICES.txt).

Created in [T3 Code](https://t3.codes).
