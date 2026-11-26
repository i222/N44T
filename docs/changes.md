# Changes

## 2026-11-26 — Project status freeze

Documented that development of the current Tauri/React implementation is frozen while the project transitions to a Rust/gpui-kit stack. Added the same status and contribution boundary to both README versions and `CONTRIBUTING.md`.

## 2026-11-26 — README product and technical description

Rewrote both README versions around the real problem N44 addresses: accumulated and duplicated files that are hard to review. The description now emphasizes hash-based content identity, metadata and copy tracking, structured search with previews/grouping/exclusions, reliable scanning, and planned selective copying. The English and Russian versions mirror each other and cross-link.

## 2026-11-26 — English README

Added an English `README.md` while retaining the Russian `README.ru.md`, preserving the documented commands, architecture, privacy notes, and platform limitations in both versions.

## 2026-11-26 — Application icon and bundle assets

Added a minimal vector N44 monogram with only the letter and a dark gradient background, then regenerated the macOS, Windows, and Store assets with the Tauri icon tool. The bundle now uses verified macOS/Windows targets and a stable non-conflicting application identifier.

## 2026-11-26 — Public fixture and publication hygiene

Replaced the scan example with 50 deterministic synthetic records, added MIT and contributor/security files, and aligned repository instructions, CI, metadata, and ignore rules with the current N44 stack. Rust scanner quality warnings were fixed without changing JSONL, SQLite, or IPC contracts.

## 2026-11-26 — Public repository preparation

Updated repository instructions and ignore rules for N44, removed generated publication artifacts, and moved historical plans and the old changelog to the local ignored archive. No JSONL, SQLite, or Tauri IPC contracts were changed.
