# Three local contributor task drafts

These are unfiled ideas. All inputs are synthetic.

## 1. Recognize a timestamp variant without changing v1 records

Some records might provide a message time under a different key. Explore this
hypothetical Claude variant in the [adapter tests](../tests/claude.test.ts).

```json
[
  {
    "uuid": "c1",
    "name": "Tide tables",
    "chat_messages": [
      { "uuid": "m1", "sender": "human", "sent_at": "2026-06-01T08:00:00Z", "text": "Use UTC." }
    ]
  }
]
```

**Done when** the sample shows 08:00 UTC. A second case with both `created_at`
and `sent_at` prefers `created_at`. An invalid alternate date gives a warning
and remains readable. All three raw objects survive export and restore unchanged.
Document the variant as experimental.

## 2. Test keyboard navigation across a long conversation

Generate one chat named **Trail map**. Use 41 messages with IDs `m1` through
`m41` and matching text `Waypoint 1` through `Waypoint 41`. Give each message
after the first a parent pointing to its predecessor. Make the last message a
decision source.

**Done when** a Playwright test can open the decision source and reach the
highlighted 41st message on page 2, return to the first 40 messages, then
navigate forward again without a mouse. Check focus is visible after each
transition and no other conversation opens. Keep screenshots and traces off.

## 3. Read a v1 backup using a second language

Use a standard library in another language, such as Python. Take the
[valid](../fixtures/valid-v1.json) and [damaged](../fixtures/broken-v1.json)
backups as inputs. Run the reader away from the checkout.

**Done when** a directory containing only the script and one file is enough.
The valid file exits 0, reports the offline decision and airplane-mode test,
verifies `guide.txt` at 25 bytes and identifies the missing `waypoints.csv`.
The broken file exits nonzero with a digest error. Neither run prints raw
history or private notes. Document what the reader leaves unchecked.
