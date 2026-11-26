import { useCallback, useState } from 'react'
import type { Locale } from './types'

const LOCALE_STORAGE_KEY = 'n44.locale'

function readStoredLocale(): Locale {
	try {
		const stored = localStorage.getItem(LOCALE_STORAGE_KEY)
		if (stored === 'en' || stored === 'ru') return stored
	} catch {
		// ignore
	}
	return 'ru'
}

export function useLocalePreference(): [Locale, (locale: Locale) => void] {
	const [locale, setLocaleState] = useState<Locale>(readStoredLocale)

	const setLocale = useCallback((next: Locale) => {
		setLocaleState(next)
		try {
			localStorage.setItem(LOCALE_STORAGE_KEY, next)
		} catch {
			// ignore
		}
	}, [])

	return [locale, setLocale]
}
