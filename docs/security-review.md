# Security review: 1.0.1

Reviewed on 7 December 2026. This is a record of checks and limits, not a promise of anonymity or absence of vulnerabilities.

## Runtime attack surface

The plugin accepts launcher text and settings, reads Markdown files in a selected vault, appends capture text, opens Obsidian URIs, and optionally calls a local TaskNotes server. It does not expose a server, accept remote requests, collect analytics or install runtime dependencies. The optional TaskNotes token remains in a private local file or process environment, outside the repository and synchronized Wox settings.

Path tests cover traversal, Windows alternate data streams, symlinks, hard links and unsupported encodings. HTTP tests cover loopback restriction, authentication rejection, redirect refusal and vault verification before transmitting task text. Action tests cover hiding Wox, duplicate callbacks and serialized writes. The selected vault and software running under the same OS account are trusted; filesystem races by another local process and simultaneous editing by Obsidian remain limits.

Three regular expressions in the append parser were replaced with literal, linear scans after a source scan flagged potential excessive backtracking. Tests retain the existing Markdown fence, horizontal-rule and CRLF/whitespace behavior. A note with 100,000 leading blank lines is included as a regression case.

## Local checks before publication

- The complete reachable repository history is checked for the maintainer's approved commit identity and known private contact fingerprint. The public rule contains a fingerprint, never the private address. Other contributors' attribution is preserved.
- Gitleaks 8.30.1 checks complete history and staged changes with redacted output. The installer uses a fixed official HTTPS release and platform-specific SHA-256 checksums. Missing tools, exclusions or findings stop the hooks. Synthetic tests verify old secrets behind a clean tip, conflicting author/committer overrides, missing tooling and hooks surviving branch changes.
- Runtime and development npm dependency graphs are empty. The committed lockfile makes this explicit; `npm ci --ignore-scripts` and `npm audit --omit=dev` check that state.
- Semgrep 1.188.0 uses the official `semgrep/semgrep-rules` JavaScript and Python language-security rules at commit `8eb1ac1eaf0926a8b0434a68552f74edcda40db4`. Metrics and version checks are disabled. Bandit 1.9.4 checks Python tooling. Raw scan reports stay local.
- The packager reads a fixed file list. The release checker rejects unexpected or duplicate archive members and excessive member sizes, checks integrity and the contact fingerprint, then scans the extracted allowlisted contents for secrets. It never extracts arbitrary archive paths.
- Source tests also run against the extracted `.wox` entry point. The package is rebuilt and compared for deterministic bytes.

## Reviewed scanner findings

The remaining Semgrep findings concern local helper processes and the scanner download. Bandit reports subprocess audit notices and a URL-scheme audit notice in the same tooling. These are reviewed as follows, without suppressing the rules:

| Finding | Evidence and disposition |
| --- | --- |
| Dynamic URL / URL scheme | The installer constructs only `https://github.com/gitleaks/gitleaks/releases/download/` URLs from a fixed version and enumerated OS/architecture pairs. No query or remote input selects a URL. An archive must match the pinned SHA-256 before its single named executable member is read or run. |
| Subprocess / tainted arguments | Helpers use argument arrays with `shell=False`. Publication modes are an exact allowlist. Executable/script paths are fixed in the installed Git-private directory or the local Python interpreter; Git runs from the trusted developer/CI PATH. Git refs are passed as data. Task text, tokens and note content never become executable commands. |
| Test helper subprocess | The helper runs Git/Python only inside temporary synthetic fixture repositories. Tests deliberately construct rejected histories locally; no fixture is pushed or released. |

These tools are maintainer utilities, absent from the `.wox` runtime. A compromised local interpreter, Git installation or OS account remains outside the boundary. Findings must be reassessed when these call sites change.

## Ongoing gates and limits

Pinned GitHub Actions run regression tests on Windows and Linux, full-history privacy/secret checks, the locked dependency audit and CodeQL. CodeQL receives only the permissions needed to report code-security results. Release publishing runs only after those jobs pass, on a default-branch push or an explicit maintainer workflow dispatch with publication selected. Pull-request runs cannot publish releases. Branch rules must require privacy/security checks and block deletion and force pushes, with changes reviewed through pull requests.

GitHub security features and account email privacy are separate service settings and must be verified in the service. They are not established merely by committing this document. CI runs after upload and never replaces local publication checks. No scanner detects every possible secret, every form of identifying information or every software defect. A live Windows Wox/Obsidian/TaskNotes session was not available for this review; host API, filesystem and HTTP behavior are covered by automated fixtures.
