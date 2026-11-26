# N44

**N44 — an application for cataloging and managing large file collections.**

<img src="n44-app/icons/app-icon-1024.png" alt="N44 application icon" width="60">

Files accumulate over time: they are copied, duplicated, moved between drives, and forgotten in folders. Without descriptions, tags, and a single view of where copies are stored, finding the right document and maintaining the collection becomes difficult. With large collections of documents, photos, and scanned pages, manual review becomes impractical.

N44 addresses this by building a single file catalog. Each file is unambiguously identified by the hash of its content, and all known physical copies on different volumes are linked to that record. The record stores the file metadata, description, tags, and copy locations.

This makes it possible to search and review the collection in a structured way: use previews, group records by parameters, apply filters, and exclude unwanted paths or categories. N44 focuses on reliable, fast filesystem scanning and clear presentation of catalog results.

Selective copying of a file set selected by parameters is planned for a future version.

Status: development of the current implementation is frozen while the project transitions to a Rust/gpui-kit stack. This repository contains the current Tauri/React implementation; no new changes are planned here until the transition is complete.

## The core model

N44 separates **content** from **location**:

- **AFile** is the content itself — one catalog record per unique set of bytes, owning your name, description, tags, and custom fields.
- **FileInstance** is one physical copy of that content on a specific volume, with its path, timestamps, online status, and verification state.

Content in the N44 model is immutable: changing even one byte creates a new file object. The file name, extension, and path do not define identity; they describe its presentation and physical location.

A duplicate is therefore not a nuisance to clean up blindly; it is a second instance of the same record. You see every copy, know which ones are reachable, and decide what to keep.

## Key capabilities

### Catalog and search

- One record per unique content, with all of its instances listed beneath it (total, online, and controlled counts at a glance).
- Case-insensitive, Unicode-aware search over name, description, UUID, file name, path, and extension.
- Include filters by tags, media type, MIME type, extension, and dates; a separate *hide* layer removes whatever you do not want to see without touching the data.
- Table view and a **grouped tree** with up to three levels — by type, MIME, extension, created/modified date (year, month, or day), camera model, or tag — plus numbered grouping presets for one-click switching.
- A detail panel with preview, instances, and scanner data; fullscreen preview with pinch and wheel zoom; live **PDF-to-Markdown** text preview; open a file or reveal its location in Finder or Explorer.
- Keyboard-first navigation of both table and tree.

### Your metadata

- Editable display name, description, and tags.
- Custom text fields and custom date fields with key autocomplete.
- Bulk editing of tags and fields across a selection.
- Scanner-derived metadata is kept separate and read-only, so a rescan never overwrites your own annotations.

### Scanner and metadata extraction

- A fast Rust scanner with include/exclude globs, file-size limits, and ignore patterns.
- Selectable metadata sections: EXIF, video tracks, audio tags, PDF properties, and PNG text, including GPS coordinates when requested.
- **Rules** that automatically add tags and `source`-style fields from path, file name, extension, or media type — for example, marking everything under a messenger or screenshot folder.
- Rescans match known content and re-link it instead of creating duplicates; your own metadata is preserved.

### Volumes and availability

- Removable and internal volumes are tracked with a stable identity, so a drive keeps its catalog entries when it is unplugged and reconnected.
- Online status of volumes, and therefore of every instance, is refreshed on demand.

### Controlled storage

A *controlled storage* is a named root folder on a volume that N44 manages on purpose:

- **Create / clone / connect** folders as controlled places; connecting uses your current grouping as a path recipe.
- **Sync** copies missing files with streamed BLAKE3 hashing.
- **Check** verifies integrity by hash and records when each instance was last checked.
- **Clean** finds orphaned files and removes them on request.

### Local-first by design

- A single SQLite database file that you choose and own; one open database session at a time, protected by a sidecar lock.
- No accounts, no telemetry, no cloud backend, and no upload of file contents.

## How it works

```text
┌─────────────┐   JSONL   ┌──────────────────┐   SQLite   ┌──────────────┐
│ n44-scanner │ ────────▶ │ n44-core ingest  │ ─────────▶ │  Catalog DB  │
│  (Rust CLI) │           │ match · merge    │            │ AFile ·      │
└─────────────┘           └──────────────────┘            │ FileInstance │
                                    ▲                     └──────┬───────┘
                                    │ typed IPC                  │
                          ┌─────────┴─────────┐                  │
                          │  React UI (MUI /  │ ◀────────────────┘
                          │  Fluent) in Tauri │
                          └───────────────────┘
```

1. The scanner walks a root folder and writes one JSON record per file.
2. The ingest layer matches each record to existing content and either creates a new `AFile` or adds/updates a `FileInstance`.
3. The UI reads and edits the catalog only through a typed service layer; it never touches the database or filesystem directly.

## Technical details

### Identification and deduplication

File content in the N44 model is immutable: changing even one byte creates a new `AFile`. The file name, extension, and path do not define identity; they describe the file's presentation and physical location.

An existing file is looked up in this order: a stored file UUID (extended attribute) when present, then file-system identity (inode / file index with timestamps), then content hashes. Hashing uses BLAKE3 in two tiers:

- a fast partial hash (head, middle, tail, and size) cheaply rules out non-matching files;
- a full hash is computed immediately for files below a configurable threshold (default 100 MB, minimum 10 MB) in `auto` mode, and otherwise when needed.

Identical full hashes resolve to the same `AFile`. Instances are deduplicated by volume, path, and file name with extension.

### Data model

- **Schema v6** is a clean baseline. Databases at versions 1–5 are not migrated and must be recreated.
- Scanner-derived values live in a dedicated `info` table; user fields and user date fields are stored separately.
- Volumes carry a stable identifier stored in `.n44/volume.id`; controlled places carry `.n44/place.id`. Both are validated before any write.
- `MetaAsset` (grouping of file versions) is modeled but is a future capability.

### Architecture

- **Tauri 2** desktop shell with a **React 18** + **Vite** front end.
- **Rust workspace**: `n44-scanner`, `n44-db`, `n44-core`, `n44-app`. SQLite access, scanning, copying, hashing, and orchestration all stay in Rust.
- Thin typed IPC layer in `n44-ui-core`; presentational components never call Tauri directly.
- Two interchangeable UI kits — **MUI** (primary, used for new development) and **Fluent UI v9** (frozen, kept for compatibility).
- Lists use TanStack Virtual for smooth scrolling over large catalogs.
- Scanner and database crates have no UI dependencies, and the core crate has no Tauri or browser dependencies.

### Contracts

Three contracts are treated as stable and are changed only deliberately:

- the scanner JSONL format ([`docs/scanner-data-format.md`](docs/scanner-data-format.md));
- the SQLite schema ([`docs/data-architecture.md`](docs/data-architecture.md));
- the typed Tauri IPC payloads in `n44-ui-core`.

## Data and privacy

- The database and settings are stored locally; the application has no cloud backend.
- The scanner writes JSONL locally and does not upload file contents.
- The OpenStreetMap link for GPS coordinates opens only after an explicit user action.
- Do not add real `.sqlite` files, `.env` files, user JSONL, or scan results to Git. Public tests use the synthetic fixture [`docs/examples/scan-005.jsonl`](docs/examples/scan-005.jsonl).

## Known limitations

- Early development: behavior, UI, and features may change.
- Windows packaging and UI have not yet had a manual smoke test.
- Controlled-storage sync runs synchronously, without progress events or a retry/skip dialog.
- Writing the volume marker on Windows requires elevation that is not implemented; such writes are blocked with an explanation.
- No automatic detection of file versions (`MetaAsset`) yet.
- Existing lint warnings and development-only dependency advisories are tracked in [`docs/tech-debt.md`](docs/tech-debt.md).

## Requirements

- Node.js 20+ and npm.
- Stable Rust and Cargo.
- macOS: Xcode Command Line Tools.
- Windows: Microsoft C++ Build Tools and WebView2.

The target platforms are macOS and Windows. Specific minimum OS versions and release bundles will be documented only after the corresponding manual verification.

## Getting started

```bash
git clone https://github.com/i222/N44T.git N44T
cd N44T
npm ci
npm run tauri -- dev
```

Cargo downloads Rust dependencies during the first build. To run only the web UI, use `npm run dev`.

## Development and checks

```bash
npm run build
npm run lint
npm run format:check
cargo fmt --check
cargo check --workspace --all-targets
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace
```

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for contribution guidelines and [`SECURITY.md`](SECURITY.md) for reporting vulnerabilities.

## Standalone scanner

The scanner does not open SQLite and emits a `ScanRecord` stream in JSONL, so it can be used on its own:

```bash
cargo run -p n44-scanner -- \
  --root "/path/to/scan-root" \
  --config n44-scanner/scanner.config.example.json \
  --hash auto \
  --out ./scan-001.jsonl
```

The scanning policy is documented in [`docs/scanner-config.md`](docs/scanner-config.md), and the JSONL format in [`docs/scanner-data-format.md`](docs/scanner-data-format.md).

## Building

```bash
npm run tauri -- build
```

Bundle and icon configuration is in [`n44-app/tauri.conf.json`](n44-app/tauri.conf.json). The target bundle types are macOS `app`/`dmg` and Windows `nsis`/`msi`.

## Repository layout

```text
n44-app/          Tauri crate, commands, platform shell, and bundle configuration
n44-ui-core/      IPC service layer, i18n, bootstrap, and UI-kit selection
n44-ui-fluent/    Fluent UI v9 implementation
n44-ui-mui/       MUI implementation
n44-core/         ingest, merge, query, volumes, and orchestration
n44-db/           SQLite schema and queries
n44-scanner/      standalone filesystem scanner → ScanRecord JSONL
docs/             current architecture, contracts, and living docs
```

## Documentation

- [Main view](docs/main-view.md) — layout, modes, filters, grouping, and keyboard behavior.
- [Controlled storage](docs/controlled-storage.md) — markers, operations, and limits.
- [Data architecture](docs/data-architecture.md) — `AFile`, `FileInstance`, and the SQLite schema.
- [Scanner configuration](docs/scanner-config.md) and [scanner data format](docs/scanner-data-format.md).

## License

This project is distributed under the [MIT License](LICENSE).
