import {
	type GroupBy,
	type GroupField,
	type GroupSpec,
	isDateGroupField,
	isTagsGroupField,
	normalizeGroupBy,
} from './groupTree'
import { parseGroupBy } from './mainViewPrefs'

const STORAGE_KEY = 'n44.groupPresets'

/** Soft cap; list length is dynamic up to this. */
export const MAX_GROUP_PRESETS = 9

export type GroupPreset = {
	groupBy: GroupBy
}

export type GroupSpecLabels = {
	field: (field: GroupField) => string
	grainYear: string
	grainMonth: string
	grainDay: string
	none: string
}

export function loadGroupPresets(): GroupPreset[] {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (raw == null) return []
		const parsed = JSON.parse(raw) as unknown
		if (!Array.isArray(parsed)) return []
		const out: GroupPreset[] = []
		for (const item of parsed) {
			if (!item || typeof item !== 'object') continue
			const src = item as Record<string, unknown>
			const groupBy = parseGroupBy(src.groupBy)
			if (!groupBy[0]) continue
			out.push({ groupBy })
			if (out.length >= MAX_GROUP_PRESETS) break
		}
		return out
	} catch {
		return []
	}
}

export function saveGroupPresets(presets: GroupPreset[]): void {
	const normalized = presets
		.slice(0, MAX_GROUP_PRESETS)
		.map((preset) => ({ groupBy: normalizeGroupBy(preset.groupBy) }))
		.filter((preset) => preset.groupBy[0] != null)
	localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
}

export function formatGroupSpec(spec: GroupSpec, labels: GroupSpecLabels): string {
	const field = labels.field(spec.field)
	if (isDateGroupField(spec.field)) {
		const grain = spec.dateGrain === 'year'
			? labels.grainYear
			: spec.dateGrain === 'day'
			? labels.grainDay
			: labels.grainMonth
		return `${field} (${grain})`
	}
	if (isTagsGroupField(spec.field)) {
		const order = spec.tagOrder ?? []
		return order.length > 0 ? `${field}: ${order.join(' → ')}` : field
	}
	return field
}

export function formatGroupBy(groupBy: GroupBy, labels: GroupSpecLabels): string {
	const parts: string[] = []
	const normalized = normalizeGroupBy(groupBy)
	for (const spec of normalized) {
		if (!spec) break
		parts.push(formatGroupSpec(spec, labels))
	}
	return parts.length > 0 ? parts.join(' · ') : labels.none
}

export function replaceGroupPreset(presets: GroupPreset[], index: number, groupBy: GroupBy): GroupPreset[] {
	if (index < 0 || index >= presets.length) return presets
	const next = [...presets]
	next[index] = { groupBy: normalizeGroupBy(groupBy) }
	return next
}

export function appendGroupPreset(presets: GroupPreset[], groupBy: GroupBy): GroupPreset[] {
	if (presets.length >= MAX_GROUP_PRESETS) return presets
	if (!groupBy[0]) return presets
	return [...presets, { groupBy: normalizeGroupBy(groupBy) }]
}

export function removeGroupPreset(presets: GroupPreset[], index: number): GroupPreset[] {
	if (index < 0 || index >= presets.length) return presets
	return presets.filter((_, i) => i !== index)
}
