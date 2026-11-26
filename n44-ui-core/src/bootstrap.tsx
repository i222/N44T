import { FluentApp } from 'n44-ui-fluent'
import { MuiApp } from 'n44-ui-mui'
import { closeDatabase, type UiKit } from 'n44-ui-core'
import { StrictMode, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nProvider } from './i18n'
import { useUiKitPreference } from './useUiKitPreference'

function UiKitRoot() {
	const [uiKit, setUiKitState] = useUiKitPreference()

	const setUiKit = useCallback(
		(kit: UiKit) => {
			if (kit === uiKit) return
			void closeDatabase().finally(() => setUiKitState(kit))
		},
		[uiKit, setUiKitState],
	)

	if (uiKit === 'mui') {
		return <MuiApp uiKit={uiKit} onUiKitChange={setUiKit} />
	}

	return <FluentApp uiKit={uiKit} onUiKitChange={setUiKit} />
}

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<I18nProvider>
			<UiKitRoot />
		</I18nProvider>
	</StrictMode>,
)
