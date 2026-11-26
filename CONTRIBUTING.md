# Contributing to N44

N44 is early-development desktop software. Before changing behavior, read the current living documents in `docs/` and keep JSONL, SQLite, and Tauri IPC contracts stable unless the change is explicitly approved.

## Project status

Development of the current Tauri/React implementation is frozen while the project transitions to a Rust/gpui-kit stack. Do not start new features, UI refactors, or architectural work in this repository unless it is explicitly approved. The instructions below describe the current implementation and remain relevant for approved maintenance, documentation, security, and reproducibility work.

## Development setup

1. Install Node.js 20+, npm, Rust stable, and the platform prerequisites from `README.md`.
2. Run `npm ci`.
3. Use a temporary SQLite profile for local and destructive tests. Do not use a personal database or scan output.

## Change guidelines

- New UI belongs in `n44-ui-mui`; do not modify the frozen Fluent implementation unless the task explicitly requires it.
- Keep Tauri calls behind the service layer in `n44-ui-core`.
- Keep blocking filesystem and SQLite work in Rust.
- Keep user-facing copy in the existing i18n dictionaries.
- Do not add secrets, personal fixture data, generated schemas, build output, or local scanner configuration.
- Add or update the relevant living document and a concise entry in `docs/changes.md` when behavior or layout changes.

## Local checks

```bash
npm run build
npm run lint
npm run format:check
cargo fmt --check
cargo check --workspace --all-targets
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace
```

## Pull requests

Describe the user-visible result, affected contracts, and verification performed. For platform-specific changes, state which platform was checked and which checks remain manual.
