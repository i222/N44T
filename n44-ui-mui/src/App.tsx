import type { DbListEntry, UiKit } from 'n44-ui-core'
import { closeDatabase } from 'n44-ui-core'
import { useEffect, useState } from 'react'
import { MainScreen } from './screens/MainScreen'
import { PickerScreen } from './screens/PickerScreen'
import { SettingsScreen } from './screens/SettingsScreen'

type View = 'picker' | 'main' | 'settings'

type Props = {
	uiKit: UiKit
	onUiKitChange: (kit: UiKit) => void
}

export function App({ uiKit, onUiKitChange }: Props) {
	const [view, setView] = useState<View>('picker')
	const [db, setDb] = useState<DbListEntry | null>(null)

	useEffect(() => {
		return () => {
			void closeDatabase()
		}
	}, [])

	if (view === 'settings') {
		return <SettingsScreen onBack={() => setView(db ? 'main' : 'picker')} />
	}

	if (view === 'main' && db) {
		return (
			<MainScreen
				db={db}
				onSwitchDb={() => {
					setDb(null)
					setView('picker')
				}}
				onOpenSettings={() => setView('settings')}
			/>
		)
	}

	return (
		<PickerScreen
			uiKit={uiKit}
			onUiKitChange={onUiKitChange}
			onOpened={(entry) => {
				setDb(entry)
				setView('main')
			}}
		/>
	)
}
