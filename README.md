# Obsidian Quick Capture

Capture into your Obsidian vault from Wox: timestamped logs, text, tasks, and note search. Free and open source under the MIT licence. Windows, Wox 2.4.2+ and Node.js 22+ (24 LTS recommended).

Obsidian can be closed for normal capture and search. **TaskNotes is an optional extra** for native task notes and natural-language parsing.

## Screenshots

Log capture in Wox:

![Log capture in Wox](https://raw.githubusercontent.com/Archetype444/Obsidian-Quick-Capture/main/screenshots/log-capture.png)

Append capture in Wox:

![Append capture in Wox](https://raw.githubusercontent.com/Archetype444/Obsidian-Quick-Capture/main/screenshots/append-capture.png)

The resulting daily note in Obsidian:

![Daily note with a timestamped log and appended bullet](https://raw.githubusercontent.com/Archetype444/Obsidian-Quick-Capture/main/screenshots/daily-note-result.png)

These demonstration screenshots were supplied and approved for public publication by the maintainer. The two Wox launcher images are available for the plugin store listing.

## Install

Download `ObsidianQuickCapture.wox` from Releases, open it with Wox and choose Install. Then set **Wox Settings → Plugins → Obsidian Quick Capture → Vault folder** to your own vault. The default is empty: no personal vault path is distributed.

This is a separate plugin with ID `f4200bd2-291c-4214-a125-a1a6c26c5805`. It does not inherit or replace TaskNotes Capture settings. Disable the old capture plugin before enabling overlapping `t`, `td`, `l`, `a`, `o` keywords. Other plugins can remain installed. Wox packages do not use application signing keys; the distinct plugin UUID provides the separate identity. No private signing key is embedded or distributed.

## Use

| Keyword | Action |
| --- | --- |
| `l text` | Create today's note if needed and append a timestamped log block. |
| `a text` | Continue the final bullet list; otherwise append a paragraph. |
| `t text` | Append a Markdown task checkbox to today's note. |
| `td text` | Append a task with a link to the configured default project (`t`). |
| `o text` | Search note titles first, then fuzzy note contents in the background. |

Enter saves and closes Wox. Ctrl+Enter saves and leaves the same capture keyword ready. Ctrl+Shift+C copies the entered text. A bare `t` or `td` shows no sample task. Capturing happens only when you choose the save action. The plugin does not insert your typing into files while you compose it.

The supplied default daily path is `333/daily life/MMMM YYYY/DD-MM-YYYY-dddd.md`. For instance, a December note is placed under its month folder with an English weekday in the filename. Empty daily notes are created automatically. Logs use:

```markdown
- ###### HH:mm
	- text
```

(The indent above is a tab.) An append continues that inner list. A later log gets a separate timestamp and a blank line. Paragraph appends use a blank line. Dates in TaskNotes previews use `dd-mm-yyyy`; API date payloads retain TaskNotes' native format.

## Customisation

All settings are available in Wox's plugin settings:

| Setting | Default | Purpose |
| --- | --- | --- |
| Vault folder | Empty | Absolute path to your own vault. |
| Obsidian config folder | `.obsidian` | Vault-relative configuration folder. |
| Daily-note base folder | `333/daily life` | Vault-relative daily-note root. |
| Monthly folder format | `MMMM YYYY` | Set another folder pattern, or empty for no month folder. |
| Daily filename format | `DD-MM-YYYY-dddd` | Filename without `.md`. |
| Task creation | Markdown checkbox | Switch to TaskNotes only if you want its integration. |
| Project for td | `t` | Markdown note link, or TaskNotes project identifier. |
| Append behaviour | Continue final list | Can always start a paragraph instead. |
| Log time format | `HH:mm` | Choose the timestamp format. |
| Log heading level | 6 | Any heading level from 1 to 6. |
| Log indent | Tab | Tab or four spaces. |
| Blank lines | 1 | Paragraph/log separation: 0–5 blank lines. |
| Initial text for new notes | Empty | Optional text; `{date}` uses filename format, literal `\n` adds a line break. |
| Automatic daily creation | On | Turn off to require an existing note. |
| Parsing preview | On | Applies only to TaskNotes tasks. Enter creates without a required form. |
| Search results per group | 40 | 5–200; titles rank above contents. |
| Success notifications | Off | Optional capture notification. |
| Private TaskNotes token file | Empty | Absolute path to a private UTF-8 text file on this device. |
| Token environment variable | `OQC_TASKNOTES_TOKEN` | Optional credential source; takes precedence over a token file. |

Date/folder tokens: `YYYY`, `MMMM`, `MM`, `DD`, `dddd`, `HH`, `mm`. Put literal text inside `[brackets]`. English month and weekday names use the computer's local calendar. Use vault-relative folders; paths cannot escape the vault. Root-level daily notes can use an empty base/month folder.

## Optional TaskNotes integration

1. Install TaskNotes in the same vault. Open TaskNotes → Advanced → HTTP API (Integrations in v4), enable the API and restart Obsidian if enablement or port changed. Keep Obsidian running for native tasks.
2. Copy this PC's current TaskNotes token. A masked field can be selected and copied with Ctrl+A, Ctrl+C.
3. Store the token in a **private one-line UTF-8 file outside your vault and repositories**, or in the `OQC_TASKNOTES_TOKEN` user environment variable. Point the plugin's token-file setting at the private file. Do not paste credentials into project files or GitHub. Restrict the file to your OS user. Environment variables and text files are local credential stores, not encrypted password vaults.
4. Change **Task creation** to **TaskNotes**. The API port and NLP project-trigger configuration are read from the chosen vault. An existing v4 `data.json` token is a fallback. v5's Secret Storage is not read or bypassed.
5. In TaskNotes, use `=` as its project NLP trigger to retain `=project` capture syntax. Native tasks are sent intact to TaskNotes' NLP API: priorities, projects, due/scheduled dates and other supported natural language are handled by your installed TaskNotes version. `td` prefixes its configured default project. Use a single-word TaskNotes project identifier in the default-project setting.

The token itself never goes through Wox settings APIs, plugin logs, release assets or GitHub. Only the token-file path / environment-variable name are settings. Wox may sync plugin preferences according to its own settings; paths and preferences should be treated accordingly. Vault contents are never uploaded by this plugin. TaskNotes' own integrations, Obsidian Sync and Wox are separate software with their own privacy settings.

If authentication fails, update the configured private token source with the current token from this device. Restart Wox after changing environment variables. If creation cannot be confirmed, check TaskNotes before retrying so you do not create a duplicate.

Without TaskNotes, task text is saved verbatim as a Markdown checkbox. Natural-language dates and `=project` are not interpreted in this mode. `td` adds a normal `[[project]]` link.

## Privacy and security

No analytics, accounts, ads, remote code, external runtime dependencies or background internet requests. Search runs locally in a worker. TaskNotes mode sends authenticated requests only to `127.0.0.1` on the vault's configured port; redirects are rejected. The reported vault path is checked before sending task text. No captured text or credential is sent to this repository or its author.

Read [SECURITY.md](SECURITY.md) for the threat model, limitations and checks. No claim of being vulnerability-free is made. Run only trusted Wox/Obsidian plugins, keep private credentials outside shared/synced folders, and keep a backup of your notes.

## Build and test

No `npm install` is needed. Node's test runner and Python's standard library are sufficient:

```sh
node --test tests/plugin.test.cjs
python tools/package.py
```

On Windows, `python` may be `py -3`; on other platforms it may be `python3`. The deterministic `.wox` and SHA-256 files are written under `dist/`. The store uses the stable filename `ObsidianQuickCapture.wox` through `https://github.com/Archetype444/Obsidian-Quick-Capture/releases/latest/download/ObsidianQuickCapture.wox`; this name is retained across releases. Versioned downloads remain available. GitHub Actions runs the suite on Windows and Linux, packages the same source, and publishes the 1.0.0 asset after a successful main-branch build. Release assets are not overwritten. Bump the version for a changed release.

The tests cover the host callbacks and file/HTTP behavior. A live Wox UI and the user's real TaskNotes installation are not present in the development environment; manual end-to-end verification remains necessary. The tests do not prove the absence of all vulnerabilities.
