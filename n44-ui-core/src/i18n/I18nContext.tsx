import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { en } from './en'
import { mergeMessages } from './mergeMessages'
import { ru } from './ru'
import type { Locale, Messages } from './types'
import { useLocalePreference } from './useLocalePreference'

type I18nContextValue = {
	locale: Locale
	setLocale: (locale: Locale) => void
	t: Messages
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
	const [locale, setLocale] = useLocalePreference()

	const t = useMemo(() => {
		if (locale === 'en') return en
		return mergeMessages(en, ru)
	}, [locale])

	const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t])

	return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nContextValue {
	const ctx = useContext(I18nContext)
	if (!ctx) throw new Error('useI18n must be used within I18nProvider')
	return ctx
}
