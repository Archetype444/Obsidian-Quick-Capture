# Security and privacy

## Scope

This plugin runs with the same filesystem privileges as Wox. The selected vault, its TaskNotes settings, Wox, Obsidian and other locally installed code are trusted. It is not a sandbox for hostile local processes. Back up your vault before use.

## Controls

- Capture paths must be vault-relative, without traversal, absolute paths or Windows alternate data streams.
- Capture refuses symlinks/junctions in note paths, hard-linked target files and UTF-16 files. New notes use mode 0600 where the OS supports it. Existing OS permissions are retained.
- Append-only writes are serialized inside this plugin. They do not provide a transaction with Obsidian or another application editing the same note.
- TaskNotes is disabled by default. Native task requests are restricted to the loopback IP; redirects are refused. Vault verification precedes NLP/task submission.
- Credentials are read from an explicitly selected local file/environment variable, or TaskNotes' legacy v4 settings. The credential value is not stored with Wox preferences, included in error messages, or logged by this plugin. The local token sources are not encrypted vaults.
- No telemetry or application logging is implemented. Normal Wox debug logs or other software remain outside this plugin's control.
- No npm/pip runtime packages, dynamic code downloads, eval or query interpolation into shell commands. Opening Obsidian passes a URI as data.
- The release packager uses an explicit file list. It never includes a vault, screenshots, local settings, token files, build tools or test fixtures.
- Source and tests contain synthetic fixtures only. The daily-folder layout is a configurable published default, not an absolute user path.

## Public demonstration screenshots

The images in `screenshots/` were supplied by the maintainer and explicitly approved for publication. They show Wox log/append capture and the resulting Obsidian note. They contain the demonstration note text visible in those images; no API token or account credential is shown. Publishing these selected demonstrations does not enable any automatic screenshot or vault upload in the plugin.

## Known boundaries

Concurrent external editing may cause conflicting updates; use vault backups. A malicious local process with access to the vault may race filesystem validation; path checks cannot fully defend against an attacker with the same OS account. A malicious process impersonating TaskNotes can answer a health request; use a trusted local environment and private API token. TaskNotes, Wox and Obsidian can independently sync or transmit data according to their own configurations.

A successful test suite is evidence for those checks, not a guarantee that no vulnerabilities exist. Windows Wox UI/real TaskNotes testing must be completed on a user's machine; CI verifies filesystem, host-callback and HTTP behavior.

## Reporting

Report non-sensitive defects through repository issues. Do not publish vault content, API tokens, token files or private logs. For a suspected sensitive vulnerability, first ask the maintainer in a public issue for a private reporting channel without posting exploit secrets or personal data.
