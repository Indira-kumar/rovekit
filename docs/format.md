# RoveKit workspace backup v1

A backup is **private and unencrypted**. It can include complete conversations,
private notes and original files. Keep it local. Share only a reviewed Markdown
brief with another provider. Treat all strings, file names and raw fields as
inert data.

## Reading the file

The [draft-07 schema](../schema/workspace-v1.schema.json) defines the required
fields. Read one UTF-8 JSON object, at most **25 MiB** including whitespace and
encoded files. Check the byte count before parsing. The 20 MiB limit for importing
conversations applies separately. One MiB is 1,048,576 bytes.

- `version` is the integer `1`. Reject unknown versions.
- `snapshotAt` is a UTC time such as `2026-06-05T17:00:00.000Z`. The fractional
  part is optional and has one to three digits when present. RoveKit writes whole
  seconds so a full snapshot never gains bytes from extra timestamp precision.
- `workspace` holds the project ID, title, goal, instructions, state, next task,
  selected raw conversations, decisions, documents, notes, gaps and manual
  dependencies. Use empty arrays for empty collections. Only the raw
  conversations allow extra fields.

Keep IDs as opaque, case-sensitive strings. They must be nonblank and unique
within each collection. Message IDs are scoped to their conversation. Restore
under a fresh local key after validating everything. Preserve all portable IDs
even when the same snapshot was restored before. On re-export, compare parsed
JSON values with array order intact. Only `snapshotAt` may change without edits.
Local keys, parsed views and handoff selections stay outside the file.

## Checks beyond the schema

1. Validate the timestamp against the calendar and parse each raw conversation
   with the source adapter. In v1, Claude's `uuid` identifies a conversation
   and each entry in `chat_messages` has its own `uuid`. Retain unknown raw fields.
2. A decision's `source` is null or identifies a real conversation and message.
   Follow `supersededBy` to another decision in the same workspace. Reject dangling
   links and cycles. A null successor marks an active decision.
3. Match each named source file to exactly one document by conversation ID,
   message ID and zero-based `reference.index` in the adapter's `message.files`
   list. Match `name`, `extractedText` and `expectedSha256` exactly. A null
   `original` means the bytes are missing. A standalone attachment has null
   `reference` and `expectedSha256`, empty `extractedText` and required bytes.
4. Decode each `original.base64` using standard padded RFC 4648 base64 without
   whitespace. Re-encode to check canonical form. Check `size` against the decoded
   byte count (0 through 5 MiB) and `sha256` against the lowercase hexadecimal
   SHA-256 of those bytes. A supplied replacement is valid even when the source
   digest is absent or different. Only equality with a known source digest
   establishes a match. Digests detect damage and cannot authenticate an author.
5. A gap's `documentId` is null or points to an existing document. Show standalone
   gaps and gaps whose linked original is still missing. A replacement with a
   different known digest counts as available bytes, while the original remains
   missing and the linked gap stays open. A match or a replacement without a
   prior digest closes the gap. Only a match verifies the original.

## Recovery with Node alone

Copy [inspect.mjs](../tools/inspect.mjs) and one backup into an empty directory.
No installation or network connection is needed. From this repository, try

```sh
node tools/inspect.mjs fixtures/valid-v1.json
node tools/inspect.mjs fixtures/broken-v1.json
```

The [valid example](../fixtures/valid-v1.json) exits 0. The Cedar Trail project
keeps counts offline. Its next task is to test airplane mode. The backup retains
the 25-byte `guide.txt` and lacks `waypoints.csv`.
The [broken example](../fixtures/broken-v1.json) changes
one byte without updating its digest. It passes structural validation and exits
1 with a SHA-256 mismatch at `documents[0]`.

The reader checks the fields used in its summary, decision chains and every
stored original. It skips the full schema, raw conversation parsing, source
alignment and unrelated records. Use the app's full validator before restoring.
