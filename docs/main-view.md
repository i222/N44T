# Main view (MUI)

Living UX/layout truth for `n44-ui-mui` main screen. English. Historical plans are kept in the local, ignored archive and are not part of the public documentation set.

## Layout

```
AppBar (БД / Тома / Скан / Настройки)
MainToolbar (full width)
Body: data zone | splitter | SidePanel
MainFooter (full width)
```

- AppBar: navigation only — no DB name or counts.
- `MainToolbar` spans the window width (including panel column).
- Footer groups with wider gaps: Database · Total/Shown/Selected · Filters applied N (+ reset) · Hidden M (+ show/hide).
- Body grid row is `minmax(0, 1fr)`; side panel column is height-clamped so Info scrolls inside the pane (does not paint under the footer).

## Modes

| Mode | Selection | Data component |
| :--- | :--- | :--- |
| `table` | Single `selectedUuid`, no checkboxes | `AFileList` |
| `group` | Multi `selectedIds` + checkboxes; group checkbox = all file uuids in subtree | `AFileGroupTree` (flat virtual rows, ~32px) |

Switching to table clears tree selection. Grouping is client-only over the loaded `AFileListItem[]`.

### Keyboard

**Nav keys** (↑↓←→ Home End PgUp/PgDn, incl. Shift+arrows in group): window-level while the list/tree is mounted — **except** when focus is in an input / textarea / select / contenteditable, or inside MUI Modal / Popover / Menu / Autocomplete popup. Plain ↑/↓ only move the cursor + `scrollTop` if needed. Arrow hold uses our own repeat (ignore browser `event.repeat`); keyup stops immediately.

**Info / panel:** only on **Enter** or **click** (file → Info, group → Selection). Arrows do not load preview.

| Key | Table | Group |
| :--- | :--- | :--- |
| ↑ / ↓ | Move cursor only | Move cursor only |
| Home / End / PageUp / PageDown | Jump cursor | Jump cursor (+ Shift extends row highlight) |
| → | — | Expand collapsed group (no-op if already open) |
| ← | — | Collapse open group; else move to parent |
| Enter | Open Info for cursor row | Open Info (file) / Selection (group) for cursor |
| Space | — | Toggle **checkboxes** (= selection) for highlighted rows (or cursor) |
| Shift+↑/↓ | — | Extend row **highlight** (Space target) |
| Ctrl/Cmd+A | — | Check all files in the visible set |
| Esc | Clear table selection | Clear multi-highlight |

Fullscreen Info preview (modal): **Esc** closes it first (capture), before list clear. Pinch / Ctrl+wheel zoom; tall pages scroll natively in the modal.

**Group:** cursor ring follows keyboard; preview only via Enter/click. Highlight (Shift) is for Space→checkboxes. Checkboxes = Выборка.

### Grouping

- Specs: up to three `GroupSpec` `{ field, dateGrain?, tagOrder? }` (`GroupBy` tuple).
- Fields: type, MIME, extension, created / modified, `exif_model`, `tags`.
- Date grains: year / month / day (local TZ). Empty buckets: label **`none`**.
- **Tags:** first tag from the picker’s ordered list that the file has; else `none`. Empty tag order → require ≥1 tag in the picker.
- Tree is lazy: children emit only for expanded group ids.
- Field pickers live in SidePanel → **Группировка** (not in the toolbar).
- Entering group mode (or applying a preset) opens the Grouping tab.

### Grouping presets

- Dynamic list (soft max 9), numbered 1…N.
- Storage: `localStorage` key `n44.groupPresets` (UI prefs, like suggested tags) — not scanner DB settings.
- Applied `groupBy` stays in `n44.mainView.prefs`.
- Toolbar: buttons for existing presets only (digit + tooltip with levels summary); click applies and switches to group + Grouping tab.
- Grouping tab: same preset buttons + Save / Delete dialogs (replace slot, add next, or delete by number).
- Settings: read-only-ish list of presets with delete (separate card); active grouping is not edited there.

## Side panel

Single body by `sidePanelMode: 'info' | 'filters' | 'selection' | 'grouping'`. Tabs sit at the **top of the panel** (compact, each tab individually bordered). Persisted: `localStorage` key `n44.sidePanel.mode`.

Tabs: **Инфо | Фильтры | Выбор | Группировка**. Auto: file focus → info; checkbox/group selection → selection; enter group / apply preset → grouping. Manual tabs always work. Hide lives only inside Filters (toggle in section header; no Hide toolbar button).

| Mode | Content |
| :--- | :--- |
| `info` | `DetailPanel` — title = name (+ edit); description 2-row, Enter / ✓ apply; tags always in edit Autocomplete; **user string fields** + **user datetime fields** (flat `key: value`, add with autocomplete / datetime-local); **scanner `info` read-only** flat line (metadata + info_rules, GPS → OSM); compact inner tabs; tab header row: square icon buttons (fullscreen preview modal — name + ✕, trackpad pinch / Ctrl+wheel zoom + pan, Esc; open in system) then tabs (preview / instances / data); empty tabs = centered fill placeholder; instances: copy before bold filename, path below with gap, bold dates, open/reveal on volume row. **PDF preview:** live Markdown via `pdf-inspector` (no cache) — auto first 10 text pages; button loads full document; scanned/image PDFs show a no-text message; UI renders formatted MD (`react-markdown` + GFM); fullscreen has copy of source MD (+ full-doc button when truncated) |
| `filters` | Card sections: search+tags → include facets + clear → hide (toggle in header + rules + tags); hide match = OR across dimensions |
| `selection` | `SelectionPanel` — mass tags / **variables** / **actions** (connect/disconnect to controlled storage; group mode + selection required); empty tabs = fill-centered placeholder |
| `grouping` | Three stacked level pickers + preset list + Save/Delete |

**Selection → Variables** (sections, top → bottom):

1. **Basics** — root `name` / `description` always listed (even if empty/missing for all).
2. **Dates** — user datetime fields (`user_dt_fields`); **+** to add.
3. **Fields** — user string fields (`user_fields`); **+** to add.

Aggregate states shown in the value cell: real value / **mixed** / **not set** (no duplicate state chip). Mixed: edit starts empty; tooltip lists up to 10 unique values then `…`; apply/clear asks confirm. Idle row uses edit icon; checkmark only while editing (input replaces the value, key stays).

Bulk IPC: loop existing `updateAfileTags` / `updateAfileUserField` / `updateAfileUserDtField` / name+description setters per uuid (no bulk SQL). Cleared tags stay in the Selection table until `selectedIds` change.

**Suggested keys / tags** (UI prefs, Settings — three equal columns, ~2-row chip inputs):

| Pref | `localStorage` | Used in |
| :--- | :--- | :--- |
| Field keys | `n44.knownInfoKeys` | Detail / Selection add user-field autocomplete (+ keys already on files) |
| Datetime field keys | `n44.knownDatetimeKeys` | Detail add user-dt-field autocomplete (+ keys already on file) |
| Tags | `n44.knownTags` | Tag autocomplete (toolbar, filters, hide, detail, selection) + facets; order editable with ← → |
| Group presets | `n44.groupPresets` | Toolbar + Grouping tab; Settings list + delete |

Defaults: keys/tags `[]`; presets `[]`. Chip inputs add on Enter (no in-input +).

## Toolbar

- Search with clear (X); tags Autocomplete; no clear-include button (clear in Filters + footer).
- Mode toggle table/group; numbered grouping-preset buttons when any exist (no inline group field pickers; no panel tabs).

## Visible set

`visible = include-filtered list − hide layer (if enabled)`.

Hide match: **OR across dimensions** (type / mime / ext / tags / dates) — file is hidden if it matches any active rule; within a multi-value dimension, any listed value matches.

Include dimensions (footer N): query, tags, types, mimes, exts, dates.

**Session prefs** (UI): `localStorage` key `n44.mainView.prefs` — include filter (incl. sort), hide rules + enabled, `viewMode`, `groupBy` (up to 3 levels). Restored on MainScreen mount (survives Settings round-trip and app restart). Not persisted: selection, expanded groups, focused file.

List DTO includes `tags[]`, `exif_model`, and `controlled_instance_count`. Instance cell: `total · online · controlled` (blue chip on controlled). Display name = `COALESCE(a.name, first instance name, uuid)`. Query matches (case-insensitive, Unicode) `a.name` / `a.description` / `a.uuid` and instance `file_name` / `path` / `extension`.

**Volumes screen:** volumes table + controlled-storages table (create/clone/sync/check/clean/delete). See [`docs/controlled-storage.md`](./controlled-storage.md).

## Scope / non-goals

- No table multi-select; no server group-by / pagination; no hide flag in DB; no dedicated bulk SQL.
- Fluent UI: only minimal compile fixes for the new AFile field model (MUI remains the active kit).

## File map

| Path | Role |
| :--- | :--- |
| `n44-ui-mui/src/screens/MainScreen.tsx` | State, layout, auto/manual panel mode |
| `n44-ui-mui/src/components/MainToolbar.tsx` | Search, tags, mode, preset buttons |
| `n44-ui-mui/src/components/GroupFieldPicker.tsx` | Group field (+ date grain / tag order) |
| `n44-ui-mui/src/components/PanelGrouping.tsx` | Grouping tab: levels + presets |
| `n44-ui-mui/src/components/GroupPresetDialog.tsx` | Save/replace/add/delete preset dialog |
| `n44-ui-mui/src/components/AFileList.tsx` | Table virtual list + keyboard |
| `n44-ui-mui/src/components/AFileGroupTree.tsx` | Group virtual tree + keyboard |
| `n44-ui-mui/src/lib/listKeyboard.ts` | Shared list key helpers |
| `n44-ui-mui/src/components/SidePanel.tsx` | Top tabs + mode body host |
| `n44-ui-mui/src/components/PanelFilters.tsx` | Include facets |
| `n44-ui-mui/src/components/HideRulesForm.tsx` | Hide rules UI |
| `n44-ui-mui/src/components/SelectionPanel.tsx` | Mass tags + variables + controlled-storage actions |
| `n44-ui-mui/src/components/VolumesPanel.tsx` | Volumes + controlled storages |
| `n44-ui-mui/src/components/DetailPanel.tsx` | File info |
| `n44-ui-mui/src/components/PdfMarkdownView.tsx` | PDF Markdown text pane (panel + fullscreen) |
| `n44-ui-mui/src/components/ZoomablePreview.tsx` | Fullscreen preview: pinch / Ctrl+wheel zoom; native scroll for tall pages |
| `n44-app/src/pdf_preview.rs` | Live PDF → Markdown (`pdf-inspector`); IPC `preview_pdf_markdown` |
| `n44-ui-mui/src/components/EmptyTabPlaceholder.tsx` | Centered empty-tab icon + text |
| `n44-ui-mui/src/components/MainFooter.tsx` | DB + counts + filter/hide micro-controls |
| `n44-ui-mui/src/lib/groupTree.ts` | Client group flatten + `connectItemsForSelection` |
| `n44-ui-mui/src/lib/groupPresets.ts` | Preset list persist + format |
| `n44-ui-mui/src/lib/hideRules.ts` | Client hide match |
| `n44-ui-mui/src/lib/includeFilter.ts` | Include dimension count / reset |
| `n44-ui-mui/src/lib/mainViewPrefs.ts` | Persist filter / hide / grouping |
| `n44-ui-mui/src/lib/sidePanelMode.ts` | Panel mode persistence |
| `n44-ui-mui/src/lib/knownInfoKeys.ts` | Suggested user-field key list (localStorage) |
| `n44-ui-mui/src/lib/knownDatetimeKeys.ts` | Suggested user datetime-field key list (localStorage) |
| `n44-ui-mui/src/lib/knownTags.ts` | Suggested tags list (localStorage) |
| `n44-ui-mui/src/components/StringChipEditor.tsx` | Chip list editor (optional reorder, minRows) |
| `n44-ui-mui/src/lib/fileExt.ts` | Extension from name |
| `n44-ui-mui/src/screens/SettingsScreen.tsx` | Scanner settings + suggested keys/tags + group presets |
