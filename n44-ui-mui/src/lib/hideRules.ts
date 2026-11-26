import type { AFileListItem } from 'n44-ui-core'
import { fileExtension } from './fileExt'

export type HideRules = {
	media_types: string[] | null
	mime_types: string[] | null
	extensions: string[] | null
	tags: string[] | null
	created_from: number | null
	created_to: number | null
	modified_from: number | null
	modified_to: number | null
}

export const emptyHideRules = (): HideRules => ({
	media_types: null,
	mime_types: null,
	extensions: null,
	tags: null,
	created_from: null,
	created_to: null,
	modified_from: null,
	modified_to: null,
})

export function isHideRulesActive(rules: HideRules): boolean {
	return !!(
		rules.media_types?.length
		|| rules.mime_types?.length
		|| rules.extensions?.length
		|| rules.tags?.length
		|| rules.created_from != null
		|| rules.created_to != null
		|| rules.modified_from != null
		|| rules.modified_to != null
	)
}

function inDateRange(
	value: number | null | undefined,
	from: number | null,
	to: number | null,
): boolean {
	if (value == null) return false
	if (from != null && value < from) return false
	if (to != null && value > to) return false
	return true
}

/** True when the item matches any active hide criterion (OR across dimensions). */
export function isHiddenByRules(item: AFileListItem, rules: HideRules): boolean {
	if (!isHideRulesActive(rules)) return false

	if (rules.media_types?.length) {
		if (item.media_type && rules.media_types.includes(item.media_type)) return true
	}
	if (rules.mime_types?.length) {
		if (item.mime_type && rules.mime_types.includes(item.mime_type)) return true
	}
	if (rules.extensions?.length) {
		const ext = fileExtension(item.name)
		if (ext && rules.extensions.includes(ext)) return true
	}
	if (rules.tags?.length) {
		const fileTags = item.tags ?? []
		if (rules.tags.some((tag) => fileTags.includes(tag))) return true
	}
	if (rules.created_from != null || rules.created_to != null) {
		if (inDateRange(item.created_at, rules.created_from, rules.created_to)) return true
	}
	if (rules.modified_from != null || rules.modified_to != null) {
		if (inDateRange(item.modified_at, rules.modified_from, rules.modified_to)) return true
	}
	return false
}

export function applyHideLayer(
	items: AFileListItem[],
	rules: HideRules,
	enabled: boolean,
): AFileListItem[] {
	if (!enabled || !isHideRulesActive(rules)) return items
	return items.filter((item) => !isHiddenByRules(item, rules))
}

/** Count of items removed by the hide layer when enabled. */
export function countHiddenItems(
	items: AFileListItem[],
	rules: HideRules,
	enabled: boolean,
): number {
	if (!enabled || !isHideRulesActive(rules)) return 0
	return items.filter((item) => isHiddenByRules(item, rules)).length
}
