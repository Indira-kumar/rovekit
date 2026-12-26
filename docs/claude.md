# Experimental Claude import

Choose an **already extracted, UTF-8 `conversations.json` array** up to 20 MiB.
This subset has been tested only with synthetic records. Keep the original export
somewhere private. A selected chat can contain account metadata, old replies and
other sensitive fields in its raw history. The private backup is unencrypted.

Try [the synthetic export](../fixtures/claude-variant.json). Select only **Museum
map**. Expect three messages, two alternative replies and two missing originals,
`key.txt` and `doors.csv`. Only the latter has extracted text. **Poster colors**
and its attachment should stay out of the workspace. No import approves anything
for the outgoing Markdown.

## Supported records

- Each conversation needs a nonblank string `uuid` and a `chat_messages` array.
  A blank, absent or null `name` displays as “Untitled conversation”. IDs are
  opaque and case-sensitive. The filename and title never determine membership.
- A message needs its own nonblank `uuid` and a `sender` of `human` or
  `assistant`. A missing, null or all-zero UUID `parent_message_uuid` marks a
  root. The all-zero UUID is reserved as a parent marker. Messages stay in
  export order with their parent links. Forks, multiple roots, missing parents
  and cycles require review. The adapter never chooses a winning branch.
- Optional `created_at` and `updated_at` take strings or null. Display accepts
  `YYYY-MM-DD` or ISO timestamps with seconds and a zone (`Z` or `±HH:MM`).
  Lowercase `t` and `z` work. Fractional seconds display at millisecond precision.
  Other strings produce a warning and remain in private history so older backups
  can be restored across browsers. All raw values retain their original spelling.
  A conversation prefers its update time, a message its creation time. If one
  time is unavailable, use the other or null.
- In `content`, blocks with `type: "text"` supply string `text` values joined by
  newlines. Even an empty text block takes precedence over legacy message
  `text`. Without text blocks the legacy value or an empty string is used.
- The optional arrays `files` and `attachments` contain objects. Each nonblank
  `file_name` creates a separate reference, first from files, then attachments,
  preserving order within each. Optional `extracted_content` supplies text.
  Optional `sha256` supplies 64 hex digits, lowercased in the view. Neither
  supplies original bytes. Each new document has `original: null`, a fresh UUID
  and a zero-based index into that message's combined, named references.
- Unknown fields, unsupported blocks and unnamed file objects produce warnings.
  They remain in the selected raw JSON, along with the original spelling of
  recognized values. Preservation applies to parsed JSON values. Whitespace
  between tokens and the source file's byte encoding are outside the backup.

## Validation and repeats

The [adapter](../src/core/claude.ts) checks UTF-8 size before parsing. For a ZIP,
extract it first. For a large export, split a private copy into smaller JSON
arrays of whole conversations locally. A wrapper object, malformed entry,
non-finite number or nesting deeper than 128 levels fails the entire preview.
Numbers follow JavaScript's double-precision JSON semantics. Use strings for
IDs and exact decimals. Integers outside the safe range (±9,007,199,254,740,991)
are rejected, even in unknown fields, so rounded IDs cannot mask a conflict.
Conversation and message positions in errors count from one, in export order.
Check field types and keep message IDs unique within each conversation. If two
records have the same conversation ID, preview them in separate files to avoid
ambiguous selections. An empty array is valid.

Within a workspace, repeating the same ID and JSON values counts as a duplicate.
Object key order is ignored throughout. Changes to array order, metadata or
message text count as conflicts under the same ID. Both cases leave existing
history and document originals intact. The picker labels those records before
selection and only allows new conversations through. Import a conflicting
revision into a separate workspace to keep both. Different IDs can share a title.

Each file reference repeats its source IDs. If the new references alone exceed
the 25 MiB backup limit, the merge fails without changing the workspace. Select
fewer chats or reduce a private copy of the export. The complete snapshot must
also fit before saving.

## Extending imports

1. Start with a tiny, invented fixture and a failing test in
   [the adapter suite](../tests/claude.test.ts). For example, add a file with a
   new spelling of the name field. Specify how to handle both spellings together
   and verify the raw object survives unchanged. Never commit a personal export.
2. For a Claude variant, extend the field reader and its known-field list. Keep
   the file order and indices stable for existing backups. For a different
   format, implement [`ConversationAdapter`](../src/core/model.ts) in core.
   `parse(input)` validates one decoded record. `preview(json)` bounds the input,
   validates the entire array and returns views. Use the same parser on restore.
3. Start with zero selections. Pass only approved views to
   `mergeConversations(workspace, selected)`. It returns the resulting workspace
   and counts of added records, duplicates and conflicts. This implementation
   reads Claude UUIDs and reparses Claude raw records. Before enabling a new
   format, teach merge, the backup schema, restore and the independent reader
   how to identify its records and validate references without guessing.
4. Keep file access and storage outside core. Check file size before reading
   and the full serialized snapshot limit of 25 MiB before saving. Render text
   literally, keep diagnostics free of imported values and never follow links.
   Test unknown fields, unselected data, invalid IDs, conflicts and round trips.
   Run `npm test -- tests/claude.test.ts`, then `npm run typecheck`.
