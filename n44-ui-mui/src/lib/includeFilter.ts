import type { AFileFilter } from 'n44-ui-core'

/** True when any include dimension (except sort) is set. */
export function isIncludeFilterActive(filter: AFileFilter): boolean {
	return countIncludeFilterDimensions(filter) > 0
}

/**
 * Count non-empty include dimensions:
 * query, tags, types, mimes, exts, dates (created or modified).
 */
export function countIncludeFilterDimensions(filter: AFileFilter): number {
	let n = 0
	if (filter.query?.trim()) n += 1
	if (filter.tag || filter.tags?.length) n += 1
	if (filter.media_type || filter.media_types?.length) n += 1
	if (filter.mime_type || filter.mime_types?.length) n += 1
	if (filter.extension || filter.extensions?.length) n += 1
	if (
		filter.created_from != null
		|| filter.created_to != null
		|| filter.modified_from != null
		|| filter.modified_to != null
	) {
		n += 1
	}
	return n
}

export function resetIncludeFilter(filter: AFileFilter): AFileFilter {
	return {
		sort_by: filter.sort_by ?? 'name',
		sort_dir: filter.sort_dir ?? 'asc',
	}
}
