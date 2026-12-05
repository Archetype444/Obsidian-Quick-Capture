# Validation

24 regression checks pass against the source and extracted release package on the development Linux environment. Coverage includes daily defaults, nested append/log spacing, configurable formatting/templates and empty folders, offline tasks, action de-duplication, Enter/HideApp callbacks, concurrent captures, UTF-8/CRLF, rejected UTF-16, traversal/ADS, symlink/junction and hard-link write rejection, private credential sources, TaskNotes v4/v5 authentication, wrong-vault protection, a real loopback HTTP server, rejected redirects and the packaged search worker.

Packaging uses a fixed file allowlist and deterministic ZIP timestamps. Archive integrity, entry files and checksums are checked. Runtime npm/pip dependencies: none. There is no telemetry/log upload path. The only HTTP base is literal loopback plus a validated local port. No private vault, credential, personal screenshot or journal entry is distributed.

CI is configured for Node 20 on Windows and Linux, followed by an extracted-package test and release. Until a workflow actually completes, CI is pending. Manual Windows Wox UI and actual TaskNotes checks remain outstanding: the development environment cannot run the user's Wox instance. These checks are evidence, not a guarantee of no vulnerabilities.
