# Milestone 1 design decisions

## Recovery and handoff have different audiences

A person recovering a project needs the abandoned proposals, message links and
original documents. Someone taking the next task usually needs just the latest
decision and the rule behind it. Redacting a complete backup would make every new
field a potential disclosure.

**Back up workspace** writes a versioned, unencrypted file. **Continue elsewhere**
starts empty. Its renderer names each allowed field explicitly and checks every
excerpt against one source. Superseded decisions, notes, credentials in raw
metadata and file bytes have no automatic path to Markdown. A user can still
manually type anything into the preview. The exact preview is the final boundary.

Approvals and manual edits live only in the open workspace view. Changing a
selection regenerates the brief. Editing approved text or resolving a selected
gap drops its approval. A revision check before each export catches another
tab's changes. The destination only changes the instructions and primary action.
No provider connection or verification is implied.

## One portable record, many local copies

Keep each selected conversation as raw JSON so another reader can see unknown
fields and branches. Derive the reading view from it on demand. Decisions refer
to their sources by ID. File references keep their position even when original
bytes are unavailable. A matching name or extract cannot prove file identity.

One UTF-8 file with base64 originals is easy to move and inspect using standard
libraries. Base64 costs space. The [size limits](format.md) bound that cost.
Validate the entire input, verify digests and check the size of a new export
before writing a restored copy. Only the snapshot timestamp is volatile.
Reject incompatible versions explicitly. Any future change to the meaning of a
v1 field needs a new version and a tested way to read existing files.

## Keep local use independent

A static build and IndexedDB avoid a server with access to private projects.
Random local keys allow two snapshots with the same portable IDs to coexist.
A summary store keeps the library quick to open. A single revision-checked
transaction updates the summary and full workspace together. The trade-off
is that clearing site storage can lose work, so downloads are essential.

Local database versions are independent of portable backup versions. IndexedDB
v2 refreshes missing-original counts once, reading one workspace at a time.
It preserves workspace contents, revisions and activity dates. Backups remain v1.

Strict TypeScript helps developers, while runtime checks protect the file
boundary. The app validates the small format directly, including reference
graphs and digests. Tests also check the published JSON Schema with Ajv.
The [standalone reader](../tools/inspect.mjs) intentionally shares no app code
or dependencies. Running it with just Node and a snapshot tests independence.
