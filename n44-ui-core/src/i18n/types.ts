import type { Messages } from './en'

export type { Messages } from './en'

export type Locale = 'en' | 'ru'

type DeepPartialInner<T> = T extends (...args: infer A) => infer R
	? (...args: A) => R
	: T extends object
		? { [K in keyof T]?: DeepPartialInner<T[K]> }
		: T extends string
			? string
			: T

export type DeepPartialMessages = DeepPartialInner<Messages>

export function defineLocale(override: DeepPartialMessages): DeepPartialMessages {
	return override
}
