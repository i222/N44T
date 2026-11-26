import { useCallback, useState } from 'react'
import { UI_KIT_STORAGE_KEY, type UiKit } from './uiKit'

function readStoredUiKit(): UiKit {
	try {
		const stored = localStorage.getItem(UI_KIT_STORAGE_KEY)
		if (stored === 'fluent' || stored === 'mui') return stored
	} catch {
		// ignore
	}
	return 'fluent'
}

export function useUiKitPreference(): [UiKit, (kit: UiKit) => void] {
	const [uiKit, setUiKitState] = useState<UiKit>(readStoredUiKit)

	const setUiKit = useCallback((kit: UiKit) => {
		setUiKitState(kit)
		try {
			localStorage.setItem(UI_KIT_STORAGE_KEY, kit)
		} catch {
			// ignore
		}
	}, [])

	return [uiKit, setUiKit]
}
