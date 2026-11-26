import type { Messages } from './en'
import type { DeepPartialMessages } from './types'

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function mergeDeep(base: Record<string, unknown>, override: DeepPartialMessages): Record<string, unknown> {
	const result: Record<string, unknown> = { ...base }

	for (const key of Object.keys(override)) {
		const overrideVal = override[key as keyof DeepPartialMessages]
		const baseVal = base[key]

		if (overrideVal === undefined) continue

		if (typeof overrideVal === 'function') {
			result[key] = overrideVal
		} else if (isPlainObject(overrideVal) && isPlainObject(baseVal)) {
			result[key] = mergeDeep(baseVal, overrideVal as DeepPartialMessages)
		} else {
			result[key] = overrideVal
		}
	}

	return result
}

export function mergeMessages(base: Messages, override: DeepPartialMessages): Messages {
	return mergeDeep(base as unknown as Record<string, unknown>, override) as Messages
}
