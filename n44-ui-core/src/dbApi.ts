/** Thin IPC layer — presentational UI must not call Tauri `invoke` directly. */

import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { open, save } from '@tauri-apps/plugin-dialog'

export type DbStats = {
	schema_version: number
	afile_count: number
	instance_count: number
}

export type DbListEntry = {
	path: string
	file_name: string
	mtime_unix: number | null
	size_bytes: number | null
	exists: boolean
	stats: DbStats | null
	stats_error: string | null
}

export type AFileSortBy = 'name' | 'mime' | 'size' | 'created' | 'modified' | 'instances'
export type AFileSortDir = 'asc' | 'desc'

export type AFileFilter = {
	media_type?: string | null
	mime_type?: string | null
	extension?: string | null
	media_types?: string[] | null
	mime_types?: string[] | null
	extensions?: string[] | null
	tag?: string | null
	tags?: string[] | null
	online_only?: boolean | null
	query?: string | null
	created_from?: number | null
	created_to?: number | null
	modified_from?: number | null
	modified_to?: number | null
	sort_by?: AFileSortBy | null
	sort_dir?: AFileSortDir | null
}

export type AFileListItem = {
	uuid: string
	name: string
	media_type: string | null
	mime_type: string | null
	logical_size: number
	is_online: boolean
	instance_count: number
	online_instance_count: number
	controlled_instance_count: number
	created_at: number | null
	modified_at: number | null
	tags: string[]
	exif_model: string | null
}

export type FileInstanceDto = {
	id: string
	volume_uuid: string
	volume_label: string | null
	preview_priority: boolean
	path: string
	file_name: string
	extension: string | null
	system_id: number | null
	birthtime: number | null
	mtime: number
	is_sparse: boolean
	is_readonly: boolean
	last_scanned_at: number
	hash_status: string | null
	is_online: boolean
	absolute_path: string | null
	controlled_storage_id: string | null
	control_status: string | null
}

export type AFileInfoEntry = {
	key: string
	val_string: string | null
	val_number: number | null
	val_bool: boolean | null
	val_date: number | null
}

/** User-editable string key/value (not scanner `info`). */
export type AFileUserField = {
	key: string
	value: string
}

/** User-editable datetime (Unix seconds UTC). */
export type AFileUserDtField = {
	key: string
	value: number
}

export type AFileDetail = {
	uuid: string
	name: string
	description: string | null
	logical_size: number
	fast_hash: string | null
	full_hash: string | null
	mime_type: string | null
	media_type: string | null
	tags: string[]
	created_at: number | null
	modified_at: number | null
	is_online: boolean
	instances: FileInstanceDto[]
	/** Scanner-only metadata + info_rules (read-only in UI). */
	info: AFileInfoEntry[]
	user_fields: AFileUserField[]
	user_dt_fields: AFileUserDtField[]
}

export type VolumeDto = {
	volume_uuid: string
	label: string | null
	fs_type: string
	is_removable: boolean
	supports_xattr: boolean
	preview_priority: boolean
	vuuid: string | null
	created_at: number
	last_mounted_at: number
	is_online: boolean
	instance_count: number
}

export type FilterFacets = {
	media_types: string[]
	mime_types: string[]
	extensions: string[]
	tags: string[]
}

export type IngestStats = {
	records_seen: number
	records_skipped: number
	afiles_created: number
	afiles_matched: number
	instances_created: number
	instances_skipped: number
	volumes_created: number
	volumes_updated: number
}

export type VolumeCheckWarning = {
	kind: string
	message: string
	volume_uuid: string | null
	place_uuid: string | null
	path: string | null
}

export type OnlineRefreshStats = {
	mounts_seen: number
	online_volume_ids: number
	instances_marked_online: number
	instances_marked_offline: number
	volumes_touched: number
	warnings: VolumeCheckWarning[]
	write_blocked_volume_uuids: string[]
}

export type ScanStatus = 'running' | 'cancelled' | 'done'

export type ScanProgress = {
	processed: number
	skipped_walk: number
	skipped_user: number
	current_path: string
	status: ScanStatus
	stats: IngestStats
}

export type MatchMode = 'all' | 'first'

/** Wire format matches Rust `InfoRuleSet` (flattened JSON). */
export type InfoRuleSetWire = {
	tags?: string[]
	[key: string]: string[] | undefined
}

export type StoredInfoRule = {
	enabled: boolean
	case_sensitive: boolean
	path_any: string[]
	file_name_any: string[]
	extensions: string[]
	media_types: string[]
	set: InfoRuleSetWire
}

export type StoredInfoRulesConfig = {
	case_sensitive: boolean
	match_mode: MatchMode
	rules: StoredInfoRule[]
}

export type StoredMetadataSection = {
	enabled: boolean
	fields: string[]
	tags: string[]
}

export type ScannerSettings = {
	ignore_smaller_than_bytes: number
	ignore_larger_than_bytes: number | null
	exclude_paths: string[]
	exclude_patterns: string[]
	info_rules: StoredInfoRulesConfig
	exif: StoredMetadataSection
	track: StoredMetadataSection
	audio: StoredMetadataSection
	pdf: StoredMetadataSection
	png_text: StoredMetadataSection
}

export const SCANNER_MEDIA_TYPES = [
	'Image',
	'Video',
	'Audio',
	'Document',
	'Archive',
	'Code',
	'Binary',
	'Unknown',
	'Executable/Windows',
	'Executable/macOS',
	'Executable/Linux',
	'Executable/Android',
	'Executable/iOS',
	'Executable/Java',
	'Distributive',
	'Distributive/Windows',
	'Distributive/macOS',
	'Distributive/Linux',
	'Distributive/Android',
	'Distributive/iOS',
	'Distributive/Java',
] as const

export function splitInfoRuleSet(set: InfoRuleSetWire): {
	tags: string[]
	infoFields: Record<string, string[]>
} {
	const { tags = [], ...rest } = set
	const infoFields: Record<string, string[]> = {}
	for (const [key, values] of Object.entries(rest)) {
		if (Array.isArray(values)) infoFields[key] = values
	}
	return { tags, infoFields }
}

export function mergeInfoRuleSet(tags: string[], infoFields: Record<string, string[]>): InfoRuleSetWire {
	return { tags, ...infoFields }
}

export function ruleSummary(rule: StoredInfoRule, index: number): string {
	if (rule.path_any[0]) return rule.path_any[0]
	if (rule.file_name_any[0]) return rule.file_name_any[0]
	const { tags, infoFields } = splitInfoRuleSet(rule.set)
	if (tags[0]) return tags[0]
	const infoKey = Object.keys(infoFields)[0]
	if (infoKey && infoFields[infoKey]?.[0]) return `${infoKey}: ${infoFields[infoKey][0]}`
	return `#${index + 1}`
}

export function settingsEqual(a: ScannerSettings, b: ScannerSettings): boolean {
	return JSON.stringify(a) === JSON.stringify(b)
}

export async function getScannerSettings(): Promise<ScannerSettings> {
	return invoke('get_scanner_settings')
}

export async function setScannerSettings(settings: ScannerSettings): Promise<void> {
	return invoke('set_scanner_settings', { settings })
}

export async function resetScannerSettings(): Promise<ScannerSettings> {
	return invoke('reset_scanner_settings')
}

export async function exportScannerSettings(path: string): Promise<void> {
	return invoke('export_scanner_settings', { path })
}

export async function importScannerSettings(path: string): Promise<ScannerSettings> {
	return invoke('import_scanner_settings', { path })
}

export async function pickSettingsJsonFile(): Promise<string | null> {
	const selected = await open({
		multiple: false,
		filters: [{ name: 'JSON', extensions: ['json'] }],
	})
	return typeof selected === 'string' ? selected : null
}

export async function pickSaveSettingsJsonFile(): Promise<string | null> {
	const selected = await save({
		filters: [{ name: 'JSON', extensions: ['json'] }],
		defaultPath: 'n44-scanner-settings.json',
	})
	return selected
}

export async function listRecentDatabases(): Promise<DbListEntry[]> {
	return invoke('list_recent_databases')
}

export async function openDatabase(path: string): Promise<DbListEntry> {
	return invoke('open_database', { path })
}

export async function createDatabase(path: string): Promise<DbListEntry> {
	return invoke('create_database', { path })
}

export async function closeDatabase(): Promise<void> {
	return invoke('close_database')
}

export async function currentDatabase(): Promise<DbListEntry | null> {
	return invoke('current_database')
}

export async function listAfileItems(filter: AFileFilter = {}): Promise<AFileListItem[]> {
	return invoke('list_afile_items', { filter })
}

export async function getAfile(uuid: string): Promise<AFileDetail | null> {
	return invoke('get_afile', { uuid })
}

export async function getFilterFacets(): Promise<FilterFacets> {
	return invoke('get_filter_facets')
}

export async function getVolumes(): Promise<VolumeDto[]> {
	return invoke('get_volumes')
}

export async function updateVolumeLabel(volumeUuid: string, label: string | null): Promise<void> {
	return invoke('update_volume_label', { volumeUuid, label })
}

export async function updateVolumePreviewPriority(
	volumeUuid: string,
	previewPriority: boolean,
): Promise<void> {
	return invoke('update_volume_preview_priority', { volumeUuid, previewPriority })
}

/** Live PDF → Markdown (no cache). `full=false` → first 10 pages when text exists. */
export type PdfPreviewDto = {
	pdf_type: 'text_based' | 'scanned' | 'image_based' | 'mixed' | string
	page_count: number
	pages_returned: number
	truncated: boolean
	has_text: boolean
	markdown: string | null
}

export async function previewPdfMarkdown(path: string, full: boolean): Promise<PdfPreviewDto> {
	return invoke('preview_pdf_markdown', { path, full })
}

export async function refreshVolumesOnline(): Promise<OnlineRefreshStats> {
	return invoke('refresh_volumes_online')
}

export type ControlledStorageDto = {
	id: string
	name: string
	volume_uuid: string
	place_uuid: string
	root_path: string
	description: string | null
	created_at: number
	updated_at: number
	connected_afile_count: number
	synchronized_bytes: number
	needed_bytes: number
}

export type CreateControlledStorageOutcome =
	| { status: 'created'; storage: ControlledStorageDto }
	| { status: 'needs_confirm_non_empty'; path: string }

export type CloneControlledStorageOutcome =
	| {
		status: 'created'
		result: { storage: ControlledStorageDto; failed_afile_uuids: string[] }
	}
	| { status: 'needs_confirm_non_empty'; path: string }

export type ConnectAFileInput = {
	afile_uuid: string
	rel_path: string
	file_name: string
	extension: string | null
}

export type ConnectResult = {
	created: number
	updated: number
	skipped: number
	warnings: string[]
	sync_requested: boolean
}

export type DisconnectResult = {
	deleted: number
	orphan_paths: string[]
}

export type SyncProblemStatus = 'hash_conflict' | 'no_online_source' | 'check_error'

export type SyncProblem = {
	afile_uuid: string
	path: string
	status: SyncProblemStatus
}

export type SyncPrecheck = {
	ok_count: number
	to_copy_count: number
	to_copy_bytes: number
	problems: SyncProblem[]
}

export type ConflictPolicy = 'replace_all' | 'skip_all'

export type ExecuteSyncResult = {
	copied_count: number
	copied_bytes: number
	skipped_conflicts: number
}

export type OrphanAction = { action: 'delete' } | { action: 'move'; directory: string }

export type CleanOrphansResult = {
	affected: number
	paths: string[]
}

export async function listControlledStorages(): Promise<ControlledStorageDto[]> {
	return invoke('list_controlled_storages')
}

export async function createControlledStorage(input: {
	name: string
	volumeUuid: string
	rootPath: string
	description?: string | null
	forceNonEmpty?: boolean
}): Promise<CreateControlledStorageOutcome> {
	return invoke('create_controlled_storage', {
		name: input.name,
		volumeUuid: input.volumeUuid,
		rootPath: input.rootPath,
		description: input.description ?? null,
		forceNonEmpty: input.forceNonEmpty ?? false,
	})
}

export async function cloneControlledStorage(input: {
	sourceId: string
	name: string
	volumeUuid: string
	rootPath: string
	description?: string | null
	forceNonEmpty?: boolean
}): Promise<CloneControlledStorageOutcome> {
	return invoke('clone_controlled_storage', {
		sourceId: input.sourceId,
		name: input.name,
		volumeUuid: input.volumeUuid,
		rootPath: input.rootPath,
		description: input.description ?? null,
		forceNonEmpty: input.forceNonEmpty ?? false,
	})
}

export async function updateControlledStorage(
	storageId: string,
	name: string,
	description: string | null,
): Promise<void> {
	return invoke('update_controlled_storage', { storageId, name, description })
}

export async function deleteControlledStorage(storageId: string): Promise<void> {
	return invoke('delete_controlled_storage', { storageId })
}

export async function connectAfilesToStorage(input: {
	storageId: string
	items: ConnectAFileInput[]
	syncAfter?: boolean
	forceMulti?: boolean
}): Promise<ConnectResult> {
	return invoke('connect_afiles_to_storage', {
		storageId: input.storageId,
		items: input.items,
		syncAfter: input.syncAfter ?? true,
		forceMulti: input.forceMulti ?? false,
	})
}

export async function disconnectAfilesFromStorage(input: {
	storageId: string
	afileUuids: string[]
	cleanAfter?: boolean
}): Promise<DisconnectResult> {
	return invoke('disconnect_afiles_from_storage', {
		storageId: input.storageId,
		afileUuids: input.afileUuids,
		cleanAfter: input.cleanAfter ?? false,
	})
}

export async function precheckControlledSync(input: {
	storageId: string
	checkHashes?: boolean
	fullHashAll?: boolean
}): Promise<SyncPrecheck> {
	return invoke('precheck_controlled_sync', {
		storageId: input.storageId,
		checkHashes: input.checkHashes ?? false,
		fullHashAll: input.fullHashAll ?? false,
	})
}

export async function executeControlledSync(input: {
	storageId: string
	conflictPolicy: ConflictPolicy
	moveConflictsTo?: string | null
}): Promise<ExecuteSyncResult> {
	return invoke('execute_controlled_sync', {
		storageId: input.storageId,
		conflictPolicy: input.conflictPolicy,
		moveConflictsTo: input.moveConflictsTo ?? null,
	})
}

export async function listControlledOrphans(
	storageId: string,
	keepSystemFiles = false,
): Promise<string[]> {
	return invoke('list_controlled_orphans', { storageId, keepSystemFiles })
}

export async function cleanControlledOrphans(input: {
	storageId: string
	keepSystemFiles?: boolean
	action: OrphanAction
}): Promise<CleanOrphansResult> {
	return invoke('clean_controlled_orphans', {
		storageId: input.storageId,
		keepSystemFiles: input.keepSystemFiles ?? false,
		action: input.action,
	})
}

export async function isFsJobRunning(): Promise<boolean> {
	return invoke('is_fs_job_running')
}

export async function updateAfileTags(uuid: string, tags: string[]): Promise<void> {
	return invoke('update_afile_tags', { uuid, tags })
}

export async function updateAfileName(uuid: string, name: string | null): Promise<void> {
	return invoke('update_afile_name', { uuid, name })
}

export async function updateAfileDescription(
	uuid: string,
	description: string | null,
): Promise<void> {
	return invoke('update_afile_description', { uuid, description })
}

export async function updateAfileUserField(
	uuid: string,
	key: string,
	value: string | null,
): Promise<void> {
	return invoke('update_afile_user_field', { uuid, key, value })
}

export async function updateAfileUserDtField(
	uuid: string,
	key: string,
	value: number | null,
): Promise<void> {
	return invoke('update_afile_user_dt_field', { uuid, key, value })
}

export async function ingestJsonlFile(path: string): Promise<IngestStats> {
	return invoke('ingest_jsonl_file', { path })
}

export async function startScan(root: string): Promise<void> {
	return invoke('start_scan', { root })
}

export async function cancelScan(): Promise<void> {
	return invoke('cancel_scan')
}

export async function skipScanFile(): Promise<void> {
	return invoke('skip_scan_file')
}

export async function isScanRunning(): Promise<boolean> {
	return invoke('is_scan_running')
}

export async function onScanProgress(handler: (p: ScanProgress) => void): Promise<UnlistenFn> {
	return listen<ScanProgress>('scan-progress', (e) => handler(e.payload))
}

export async function onScanFinished(handler: (p: ScanProgress) => void): Promise<UnlistenFn> {
	return listen<ScanProgress>('scan-finished', (e) => handler(e.payload))
}

export async function onScanError(handler: (message: string) => void): Promise<UnlistenFn> {
	return listen<string>('scan-error', (e) => handler(e.payload))
}

export async function pickOpenSqlite(): Promise<string | null> {
	const selected = await open({
		multiple: false,
		filters: [{ name: 'SQLite', extensions: ['sqlite'] }],
	})
	return typeof selected === 'string' ? selected : null
}

export async function pickCreateSqlite(): Promise<string | null> {
	const selected = await save({
		filters: [{ name: 'SQLite', extensions: ['sqlite'] }],
		defaultPath: 'catalog.sqlite',
	})
	return selected
}

export async function pickJsonlFile(): Promise<string | null> {
	const selected = await open({
		multiple: false,
		filters: [{ name: 'JSONL', extensions: ['jsonl'] }],
	})
	return typeof selected === 'string' ? selected : null
}

export async function pickScanDirectory(): Promise<string | null> {
	const selected = await open({
		directory: true,
		multiple: false,
	})
	return typeof selected === 'string' ? selected : null
}

export async function copyText(text: string): Promise<void> {
	await navigator.clipboard.writeText(text)
}

export async function revealInFolder(path: string): Promise<void> {
	const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
	await revealItemInDir(path)
}

export async function openWithDefaultApp(path: string): Promise<void> {
	const { openPath } = await import('@tauri-apps/plugin-opener')
	await openPath(path)
}

export async function openExternalUrl(url: string): Promise<void> {
	const { openUrl } = await import('@tauri-apps/plugin-opener')
	await openUrl(url)
}

export function formatBytes(n: number | null | undefined): string {
	if (n == null) return '—'
	if (n < 1024) return `${n} Б`
	const units = ['КБ', 'МБ', 'ГБ', 'ТБ']
	let v = n
	let i = -1
	do {
		v /= 1024
		i += 1
	} while (v >= 1024 && i < units.length - 1)
	return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}

export function formatUnix(sec: number | null | undefined): string {
	if (sec == null) return '—'
	return new Date(sec * 1000).toLocaleString('ru-RU')
}

/** Compact list cell: «Jul 2024» (en 3-letter month). */
export function formatMonthYear(sec: number | null | undefined): string {
	if (sec == null) return '—'
	const d = new Date(sec * 1000)
	const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
	return `${months[d.getMonth()]} ${d.getFullYear()}`
}

/** Local calendar day → unix seconds at start (00:00) or end (23:59:59). */
export function dateInputToUnix(value: string, endOfDay: boolean): number | null {
	if (!value) return null
	const [y, m, d] = value.split('-').map(Number)
	if (!y || !m || !d) return null
	const dt = endOfDay
		? new Date(y, m - 1, d, 23, 59, 59, 999)
		: new Date(y, m - 1, d, 0, 0, 0, 0)
	return Math.floor(dt.getTime() / 1000)
}

export function unixToDateInput(sec: number | null | undefined): string {
	if (sec == null) return ''
	const d = new Date(sec * 1000)
	const yyyy = d.getFullYear()
	const mm = String(d.getMonth() + 1).padStart(2, '0')
	const dd = String(d.getDate()).padStart(2, '0')
	return `${yyyy}-${mm}-${dd}`
}
