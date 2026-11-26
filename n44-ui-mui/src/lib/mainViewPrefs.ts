import type { AFileFilter, AFileSortBy, AFileSortDir } from 'n44-ui-core'
import {
	type DateGrain,
	type GroupBy,
	type GroupField,
	type GroupSpec,
	isDateGroupField,
	isTagsGroupField,
	normalizeGroupBy,
	normalizeGroupSpec,
} from './groupTree'
import { emptyHideRules, type HideRules } from './hideRules'

const STORAGE_KEY = 'n44.mainView.prefs'

export type PersistedViewMode = 'table' | 'group'

const GROUP_FIELDS: ReadonlySet<string> = new Set([
	'media_type',
	'mime_type',
	'extension',
	'created_at',
	'modified_at',
	'exif_model',
	'tags',
])

const DATE_GRAINS: ReadonlySet<string> = new Set(['year', 'month', 'day'])
const SORT_BY: ReadonlySet<string> = new Set([
	'name',
	'mime',
	'size',
	'created',
	'modified',
	'instances',
])
const SORT_DIR: ReadonlySet<string> = new Set(['asc', 'desc'])

export const DEFAULT_GROUP: GroupSpec = { field: 'media_type' }

export type MainViewPrefs = {
	filter: AFileFilter
	hideRules: HideRules
	hideEnabled: boolean
	viewMode: PersistedViewMode
	groupBy: GroupBy
}

export function defaultMainViewPrefs(): MainViewPrefs {
	return {
		filter: { sort_by: 'name', sort_dir: 'asc' },
		hideRules: emptyHideRules(),
		hideEnabled: false,
		viewMode: 'table',
		groupBy: [DEFAULT_GROUP, null, null],
	}
}

function asStringArray(value: unknown): string[] | null {
	if (value == null) return null
	if (!Array.isArray(value)) return null
	const next = value.filter((item): item is string => typeof item === 'string')
	return next.length > 0 ? next : null
}

function asOptionalNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asOptionalString(value: unknown): string | null {
	return typeof value === 'string' && value.length > 0 ? value : null
}

function parseFilter(raw: unknown): AFileFilter {
	const defaults = defaultMainViewPrefs().filter
	if (!raw || typeof raw !== 'object') return defaults
	const src = raw as Record<string, unknown>
	const sortBy = typeof src.sort_by === 'string' && SORT_BY.has(src.sort_by)
		? (src.sort_by as AFileSortBy)
		: 'name'
	const sortDir = typeof src.sort_dir === 'string' && SORT_DIR.has(src.sort_dir)
		? (src.sort_dir as AFileSortDir)
		: 'asc'
	return {
		media_type: asOptionalString(src.media_type),
		mime_type: asOptionalString(src.mime_type),
		extension: asOptionalString(src.extension),
		media_types: asStringArray(src.media_types),
		mime_types: asStringArray(src.mime_types),
		extensions: asStringArray(src.extensions),
		tag: asOptionalString(src.tag),
		tags: asStringArray(src.tags),
		online_only: typeof src.online_only === 'boolean' ? src.online_only : null,
		query: asOptionalString(src.query),
		created_from: asOptionalNumber(src.created_from),
		created_to: asOptionalNumber(src.created_to),
		modified_from: asOptionalNumber(src.modified_from),
		modified_to: asOptionalNumber(src.modified_to),
		sort_by: sortBy,
		sort_dir: sortDir,
	}
}

function parseHideRules(raw: unknown): HideRules {
	if (!raw || typeof raw !== 'object') return emptyHideRules()
	const src = raw as Record<string, unknown>
	return {
		media_types: asStringArray(src.media_types),
		mime_types: asStringArray(src.mime_types),
		extensions: asStringArray(src.extensions),
		tags: asStringArray(src.tags),
		created_from: asOptionalNumber(src.created_from),
		created_to: asOptionalNumber(src.created_to),
		modified_from: asOptionalNumber(src.modified_from),
		modified_to: asOptionalNumber(src.modified_to),
	}
}

export function parseGroupSpec(raw: unknown): GroupSpec | null {
	if (!raw || typeof raw !== 'object') return null
	const src = raw as Record<string, unknown>
	if (typeof src.field !== 'string' || !GROUP_FIELDS.has(src.field)) return null
	const field = src.field as GroupField
	if (isDateGroupField(field)) {
		const grain = typeof src.dateGrain === 'string' && DATE_GRAINS.has(src.dateGrain)
			? (src.dateGrain as DateGrain)
			: 'month'
		return normalizeGroupSpec({ field, dateGrain: grain })
	}
	if (isTagsGroupField(field)) {
		const tagOrder = Array.isArray(src.tagOrder)
			? src.tagOrder.filter((item): item is string => typeof item === 'string')
			: []
		return normalizeGroupSpec({ field: 'tags', tagOrder })
	}
	return normalizeGroupSpec({ field })
}

export function parseGroupBy(raw: unknown): GroupBy {
	if (!Array.isArray(raw) || raw.length === 0) return [DEFAULT_GROUP, null, null]
	const first = parseGroupSpec(raw[0]) ?? DEFAULT_GROUP
	const second = raw.length > 1 ? parseGroupSpec(raw[1]) : null
	const third = raw.length > 2 ? parseGroupSpec(raw[2]) : null
	return normalizeGroupBy([first, second, third])
}

export function loadMainViewPrefs(): MainViewPrefs {
	const defaults = defaultMainViewPrefs()
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (!raw) return defaults
		const parsed = JSON.parse(raw) as Record<string, unknown>
		const viewMode = parsed.viewMode === 'group' ? 'group' : 'table'
		const groupBy = parseGroupBy(parsed.groupBy)
		return {
			filter: parseFilter(parsed.filter),
			hideRules: parseHideRules(parsed.hideRules),
			hideEnabled: parsed.hideEnabled === true,
			viewMode,
			groupBy: viewMode === 'group' && !groupBy[0] ? [DEFAULT_GROUP, null, null] : groupBy,
		}
	} catch {
		return defaults
	}
}

export function saveMainViewPrefs(prefs: MainViewPrefs): void {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
	} catch {
		// ignore quota / private mode
	}
}
