# N44 project instructions

These instructions apply to the N44 repository.

## Priority and version-control rules

- `P0` is mandatory, `P1` is the default, and `P2` is best effort.
- Git is read-only for the agent. Do not run `git commit`, `git push`, `git checkout`, `git reset`, or `git stash`; staging and publication are performed by the human developer.
- After each completed plan step, record the result, verification, and any blocker in the active plan before starting the next step.
- Keep `docs/changes.md` concise and newest-first. Do not put code snippets in the changelog.
- Never commit secrets, credentials, private databases, generated private data, or personal scan output.

## Product and architecture

- N44 is a Tauri 2 desktop application with React 18, TypeScript, Vite, and a Rust workspace.
- UI packages are `n44-ui-core`, `n44-ui-fluent`, and `n44-ui-mui`. MUI is the active kit for new and refactored UI; Fluent is retained for the existing runtime path and receives only explicitly requested compatibility fixes.
- Rust crates are `n44-scanner`, `n44-db`, `n44-core`, and `n44-app`.
- Keep SQLite access, filesystem work, scanning, and orchestration in Rust. The UI uses the thin service/IPC layer in `n44-ui-core`; presentational components must not call Tauri `invoke` directly.
- Keep `n44-db` independent from UI code and `n44-core` independent from Tauri and browser APIs.
- Keep one open `.sqlite` session and preserve the sidecar lock behavior.

## Data and compatibility

- The current contracts are the scanner JSONL format, SQLite schema v6, and typed Tauri IPC payloads.
- Schema v6 is a clean baseline; databases at versions 1–5 are recreated rather than migrated.
- Do not change JSONL fields, database schema/migration semantics, deduplication rules, or IPC payloads without explicit approval.
- Do not edit the external scanner source tree. Changes to the embedded scanner belong in this repository's `n44-scanner/`.
- Use temporary databases for destructive or persistence tests; never use a user's live database.

## UI and platform rules

- Use React 18-compatible APIs only; do not add React 19 APIs.
- New UI belongs in `n44-ui-mui` and uses MUI. Do not add Tailwind.
- Preserve existing Russian/English i18n boundaries and keep user-facing copy polished.
- Support macOS and Windows from the start. Do not document Linux bundles unless they are verified.
- Keep file dialogs, opener behavior, volume detection, and other platform-specific behavior behind the existing Rust/service boundaries.

## Documentation and plans

- Living area documents under `docs/` are the current product truth and are written in English.
- Keep implementation history and decisions separate from living docs. Update the relevant living doc after a behavior or layout change.
- Add a short changelog entry for shipped changes. Record deferred work in `docs/tech-debt.md` when that file exists.
- Plans must state scope, invariants, files, expected observable results, verification, acceptance criteria, and rollback notes.

## Quality gates

- TypeScript: `npm ci`, `npm run build`, Biome, and dprint checks.
- Rust: `cargo fmt --check`, `cargo check --workspace --all-targets`, clippy, and relevant workspace tests.
- Run lint/format checks on touched files after substantive edits and fix meaningful findings.
- For platform-specific behavior that automation cannot prove, perform a manual macOS/Windows smoke check before publication.
