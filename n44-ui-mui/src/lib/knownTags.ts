const STORAGE_KEY = 'n44.knownTags'

/** Tags always offered in tag autocomplete (even if absent on files). */
export const DEFAULT_KNOWN_TAGS: readonly string[] = []

export function loadKnownTags(): string[] {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (raw == null) return [...DEFAULT_KNOWN_TAGS]
		const parsed = JSON.parse(raw) as unknown
		if (!Array.isArray(parsed)) return [...DEFAULT_KNOWN_TAGS]
		return parsed
			.filter((value): value is string => typeof value === 'string')
			.map((value) => value.trim())
			.filter((value, index, all) => value.length > 0 && all.indexOf(value) === index)
	} catch {
		return [...DEFAULT_KNOWN_TAGS]
	}
}

export function saveKnownTags(tags: string[]): void {
	const normalized = tags
		.map((value) => value.trim())
		.filter((value, index, all) => value.length > 0 && all.indexOf(value) === index)
	localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
}

/** Merge suggested tags ahead of facet / file tags (deduped, order preserved). */
export function mergeKnownTags(existing: readonly string[], known: readonly string[] = loadKnownTags()): string[] {
	return [...new Set([...known, ...existing])]
}
