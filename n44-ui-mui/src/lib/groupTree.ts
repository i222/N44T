import type { AFileListItem, ConnectAFileInput } from 'n44-ui-core'
import { fileExtension } from './fileExt'

export type GroupField =
	| 'media_type'
	| 'mime_type'
	| 'extension'
	| 'created_at'
	| 'modified_at'
	| 'exif_model'
	| 'tags'

export type DateGrain = 'year' | 'month' | 'day'

export type GroupSpec = {
	field: GroupField
	dateGrain?: DateGrain
	/** Ordered tag list for `tags` grouping (first match wins). */
	tagOrder?: string[]
}

/** Up to three nesting levels; trailing nulls mean unused. */
export type GroupBy = [GroupSpec | null, GroupSpec | null, GroupSpec | null]

export function normalizeGroupBy(groupBy: GroupBy): GroupBy {
	const first = groupBy[0] ? normalizeGroupSpec(groupBy[0]) : null
	const second = first && groupBy[1] ? normalizeGroupSpec(groupBy[1]) : null
	const third = second && groupBy[2] ? normalizeGroupSpec(groupBy[2]) : null
	return [first, second, third]
}

export function groupByEquals(a: GroupBy, b: GroupBy): boolean {
	const na = normalizeGroupBy(a)
	const nb = normalizeGroupBy(b)
	return JSON.stringify(na) === JSON.stringify(nb)
}

export type GroupLabels = {
	/** Empty / missing bucket label (plan: `none`). */
	empty: string
	noDate: string
}

export type FlatGroupRow = {
	kind: 'group'
	id: string
	depth: number
	label: string
	fileCount: number
	fileUuids: string[]
	/** For fast checkbox state vs selectedIds (avoid O(fileCount) scans on each render). */
	fileUuidSet: Set<string>
	expanded: boolean
}

export type FlatFileRow = {
	kind: 'file'
	id: string
	depth: number
	uuid: string
	item: AFileListItem
}

export type FlatRow = FlatGroupRow | FlatFileRow

const DATE_FIELDS: GroupField[] = ['created_at', 'modified_at']

export function isDateGroupField(field: GroupField): boolean {
	return DATE_FIELDS.includes(field)
}

export function isTagsGroupField(field: GroupField): boolean {
	return field === 'tags'
}

export function normalizeGroupSpec(spec: GroupSpec): GroupSpec {
	if (isDateGroupField(spec.field)) {
		return { field: spec.field, dateGrain: spec.dateGrain ?? 'month' }
	}
	if (isTagsGroupField(spec.field)) {
		return { field: 'tags', tagOrder: spec.tagOrder ?? [] }
	}
	return { field: spec.field }
}

function pad2(n: number): string {
	return n < 10 ? `0${n}` : String(n)
}

function formatDateKey(unix: number, grain: DateGrain): string {
	const d = new Date(unix * 1000)
	const y = d.getFullYear()
	const m = pad2(d.getMonth() + 1)
	const day = pad2(d.getDate())
	if (grain === 'year') return String(y)
	if (grain === 'month') return `${y}-${m}`
	return `${y}-${m}-${day}`
}

function bucketForItem(
	item: AFileListItem,
	spec: GroupSpec,
	labels: GroupLabels,
): { key: string; label: string } {
	switch (spec.field) {
		case 'media_type': {
			const v = item.media_type
			return v ? { key: `mt:${v}`, label: v } : { key: 'mt:', label: labels.empty }
		}
		case 'mime_type': {
			const v = item.mime_type
			return v ? { key: `mime:${v}`, label: v } : { key: 'mime:', label: labels.empty }
		}
		case 'extension': {
			const v = fileExtension(item.name)
			return v ? { key: `ext:${v}`, label: v } : { key: 'ext:', label: labels.empty }
		}
		case 'exif_model': {
			const v = item.exif_model?.trim()
			return v ? { key: `exif_model:${v}`, label: v } : { key: 'exif_model:', label: labels.empty }
		}
		case 'tags': {
			const order = spec.tagOrder ?? []
			const fileTags = new Set(item.tags ?? [])
			const match = order.find((tag) => fileTags.has(tag))
			return match
				? { key: `tag:${match}`, label: match }
				: { key: 'tag:', label: labels.empty }
		}
		case 'created_at':
		case 'modified_at': {
			const unix = spec.field === 'created_at' ? item.created_at : item.modified_at
			const grain = spec.dateGrain ?? 'month'
			if (unix == null) return { key: `${spec.field}:`, label: labels.noDate }
			const formatted = formatDateKey(unix, grain)
			return { key: `${spec.field}:${formatted}`, label: formatted }
		}
	}
}

function pathSegment(label: string, labels: GroupLabels): string {
	const value = label.trim()
	if (!value || value === labels.empty || value === labels.noDate || value.toLowerCase() === 'none') {
		return '_'
	}
	return value.replaceAll('/', '_').replaceAll('\\', '_')
}

function splitFileName(name: string): { fileName: string; extension: string | null } {
	const trimmed = name.trim()
	const dot = trimmed.lastIndexOf('.')
	if (dot <= 0 || dot === trimmed.length - 1) return { fileName: trimmed, extension: null }
	return { fileName: trimmed.slice(0, dot), extension: trimmed.slice(dot + 1) }
}

/**
 * Build controlled-instance recipes from the active grouping buckets.
 * Paths are storage-root-relative directories and use a leading slash.
 */
export function connectItemsForSelection(
	items: AFileListItem[],
	uuids: string[],
	groupBy: GroupBy,
	labels: GroupLabels,
): ConnectAFileInput[] {
	const wanted = new Set(uuids)
	const specs = activeSpecs(groupBy)
	const result: ConnectAFileInput[] = []
	for (const item of items) {
		if (!wanted.has(item.uuid)) continue
		const segments = specs.map((spec) => pathSegment(bucketForItem(item, spec, labels).label, labels))
		const { fileName, extension } = splitFileName(item.name)
		result.push({
			afile_uuid: item.uuid,
			rel_path: segments.length > 0 ? `/${segments.join('/')}` : '/',
			file_name: fileName,
			extension,
		})
	}
	return result
}

function compareLabels(a: string, b: string, empty: string, noDate: string): number {
	const rank = (s: string) => (s === empty || s === noDate ? 1 : 0)
	const ra = rank(a)
	const rb = rank(b)
	if (ra !== rb) return ra - rb
	return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

type Bucket = { key: string; label: string; items: AFileListItem[] }

function partition(items: AFileListItem[], spec: GroupSpec, labels: GroupLabels): Bucket[] {
	const map = new Map<string, Bucket>()
	for (const item of items) {
		const { key, label } = bucketForItem(item, spec, labels)
		let bucket = map.get(key)
		if (!bucket) {
			bucket = { key, label, items: [] }
			map.set(key, bucket)
		}
		bucket.items.push(item)
	}
	return [...map.values()].sort((a, b) => compareLabels(a.label, b.label, labels.empty, labels.noDate))
}

function activeSpecs(groupBy: GroupBy): GroupSpec[] {
	const out: GroupSpec[] = []
	const normalized = normalizeGroupBy(groupBy)
	if (normalized[0]) out.push(normalized[0])
	if (normalized[1]) out.push(normalized[1])
	if (normalized[2]) out.push(normalized[2])
	return out
}

/**
 * Flatten a lazy group tree: children of a group are emitted only when that group id is in `expandedIds`.
 */
export function buildFlatRows(
	items: AFileListItem[],
	groupBy: GroupBy,
	expandedIds: Set<string>,
	labels: GroupLabels,
): FlatRow[] {
	const specs = activeSpecs(groupBy)
	const rows: FlatRow[] = []

	const walk = (slice: AFileListItem[], depth: number, pathPrefix: string) => {
		if (depth >= specs.length) {
			for (const item of slice) {
				rows.push({
					kind: 'file',
					id: `${pathPrefix}/file:${item.uuid}`,
					depth,
					uuid: item.uuid,
					item,
				})
			}
			return
		}

		const spec = specs[depth]
		for (const bucket of partition(slice, spec, labels)) {
			const id = pathPrefix ? `${pathPrefix}/${bucket.key}` : bucket.key
			const expanded = expandedIds.has(id)
			const fileUuids = bucket.items.map((i) => i.uuid)
			rows.push({
				kind: 'group',
				id,
				depth,
				label: bucket.label,
				fileCount: bucket.items.length,
				fileUuids,
				fileUuidSet: new Set(fileUuids),
				expanded,
			})
			if (expanded) walk(bucket.items, depth + 1, id)
		}
	}

	if (specs.length === 0) {
		for (const item of items) {
			rows.push({ kind: 'file', id: `file:${item.uuid}`, depth: 0, uuid: item.uuid, item })
		}
		return rows
	}

	walk(items, 0, '')
	return rows
}
