# Controlled storage

Living truth for controlled storages (MUI + Rust). English. Historical requirements and implementation plans are kept in the local, ignored archive and are not part of the public documentation set.

## Terms

- **Controlled storage** — named root on a volume that owns controlled `FileInstance` rows.
- **Controlled instance** — ordinary `file_instances` row with `controlled_storage_id` and `control_status` (`connected` | `synchronized`).
- Product UI (RU v1): «контролируемое хранилище» / «контролируемый инстанс». Abbreviation «КХ» is chat-only.

## Identity markers

| Marker | Path | Contents |
| :--- | :--- | :--- |
| Volume | `<volume_root>/.n44/volume.id` | `format`, `vuuid` (`VU-…`) |
| Place | `<place_root>/.n44/place.id` | `format`, `place_uuid` (`PL-…`), expected `vuuid` |

- Atomic write (tmp + rename). Read via direct open.
- Runtime `volume_uuid` remains `VOL-{blake3(mount)}` for legacy mounts; `volumes.vuuid` is the stable id.
- **Volume Check** runs inside `refresh_volume_online`: ensure/read markers, restore missing `place.id`, collect warnings, block writes on conflicts / RO failures.
- Copy/sync/check re-validate place markers before write.

## Schema (v6 clean baseline)

- `volumes.vuuid` (nullable UNIQUE until established).
- `controlled_storages`: `id`, `name`, `volume_uuid`, `place_uuid`, `root_path`, `description`, timestamps; `UNIQUE(volume_uuid, root_path)`.
- `file_instances`: `controlled_storage_id`, `control_status`, `first_synced_at`, `last_checked_at`; partial unique `(controlled_storage_id, afile_uuid)`.
- Older DBs must be recreated (no v5→v6 migrate).

## Operations

| Op | Disk | DB | Notes |
| :--- | :--- | :--- | :--- |
| Create | mkdir + markers | insert | Non-empty root → confirm |
| Clone | mkdir + markers | insert + `connected` instances | No auto file copy / sync |
| Connect | no | merge instances | Grouping is path recipe only; optional sync-after flag |
| Disconnect | no | delete controlled instances | Optional orphan path list |
| Sync | direct copy | → `synchronized` | Precheck → policy → copy |
| Check + sync | hash verify + copy | timestamps | Full-hash-all toggle (default off) |
| Clean | delete/move orphans | no | System files optional keep (default off) |
| Delete definition | no | cascade instances | |

**Copy I/O (P0-3):** stream to final path (4 MiB buffer), BLAKE3 on the fly, try set mtime; no `.n44tmp`; no per-file `sync_all`. Integrity via later Check.

**FS job:** one process-wide gate (`fs_job`) shared with scan.

**Source pick:** online + `preview_priority`, prefer not destination volume; else any online instance.

## UI (MUI)

- **Volumes** screen: volumes table + controlled-storages table (create/clone/sync/check/clean/delete).
- **List:** `total · online · controlled` with blue chip on controlled count (`controlled_instance_count` = rows with `controlled_storage_id IS NOT NULL`).
- **Selection → Actions:** connect / disconnect; enabled only in group mode with non-empty selection. Path recipe from active `groupBy` buckets (`connectItemsForSelection`).

IPC wrappers: [`n44-ui-core/src/dbApi.ts`](../n44-ui-core/src/dbApi.ts).

## Limits / deferred

- Sync execute is synchronous (no progress events / retry-skip modal yet).
- Connect `sync_after` does not auto-run sync in UI (user syncs from volumes table).
- Clean UI: delete only (move exists in IPC).
- Windows elevation for writing `volume.id` not implemented (writes blocked with reason).
- No xattr UUID write; Fluent UI untouched.

## File map

| Path | Role |
| :--- | :--- |
| `n44-db/src/schema.rs` | Schema v6 DDL |
| `n44-core/src/volume_markers.rs` | Marker R/W |
| `n44-core/src/controlled_storage.rs` | Path helpers + storage CRUD queries |
| `n44-core/src/cs_ops.rs` | Create/clone/connect/disconnect |
| `n44-core/src/cs_copy.rs` | Direct hashed copy |
| `n44-core/src/cs_sync.rs` | Precheck / sync / orphans |
| `n44-core/src/volumes.rs` | Online refresh + Volume Check |
| `n44-app/src/state.rs` | Shared `fs_job` gate |
| `n44-app/src/commands.rs` | Tauri commands |
| `n44-ui-mui/src/components/VolumesPanel.tsx` | Two tables + dialogs |
| `n44-ui-mui/src/components/SelectionPanel.tsx` | Connect / disconnect |
| `n44-ui-mui/src/lib/groupTree.ts` | `connectItemsForSelection` |
