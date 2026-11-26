const STORAGE_KEY = 'n44.knownDatetimeKeys'

/** Keys always offered in user datetime-field autocomplete (even if absent on the file). */
export const DEFAULT_KNOWN_DATETIME_KEYS: readonly string[] = []

export function loadKnownDatetimeKeys(): string[] {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (raw == null) return [...DEFAULT_KNOWN_DATETIME_KEYS]
		const parsed = JSON.parse(raw) as unknown
		if (!Array.isArray(parsed)) return [...DEFAULT_KNOWN_DATETIME_KEYS]
		return parsed
			.filter((value): value is string => typeof value === 'string')
			.map((value) => value.trim())
			.filter((value, index, all) => value.length > 0 && all.indexOf(value) === index)
	} catch {
		return [...DEFAULT_KNOWN_DATETIME_KEYS]
	}
}

export function saveKnownDatetimeKeys(keys: string[]): void {
	const normalized = keys
		.map((value) => value.trim())
		.filter((value, index, all) => value.length > 0 && all.indexOf(value) === index)
	localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized))
}
