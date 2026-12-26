# Security and privacy

## Reporting a problem

Use the repository host's private vulnerability reporting option **if enabled**.
If no private method is listed, ask the maintainer for a private channel without
disclosing the issue. Keep vulnerability details out of public discussions.
There is no dedicated contact address or response schedule listed here.

Once a private channel is available, include the affected commit, browser and
operating system, impact, expected outcome and minimal steps using invented
data. Never send an actual export, private backup, credentials, browser profile
or screenshot containing personal data.

## Handling workspace data

- Serve a build you trust on localhost or a dedicated HTTPS origin. Scripts on
  the same origin can access the same browser storage. The production build
  bundles assets and blocks network APIs with a content security policy.
  The development server uses a local live-reload connection.
- Imported messages, extracted text and file names are untrusted. RoveKit shows
  plain text. Review excerpts for misleading instructions and sensitive content
  before copying. Treat downloaded attachments as untrusted files.
- Local storage and backups are unencrypted. Browser extensions, other users
  of the profile, clipboard sync and device backups may expose them. Use your
  own trusted profile and protect downloaded files separately. Delete older
  downloads separately when removing a local workspace.
- A successful restore checks structure, references and the integrity of stored
  bytes. An author can change both bytes and digest. Verify the source of a
  backup independently. Keep an untouched copy when investigating an error.

The app needs no service credentials. Describe manual setup steps without
including secrets. If you accidentally shared a secret, revoke or rotate it
at its source and check where copies may remain.
