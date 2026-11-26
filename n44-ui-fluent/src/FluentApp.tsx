import { FluentProvider, webLightTheme } from '@fluentui/react-components'
import type { UiKit } from 'n44-ui-core'
import { App } from './App'
import './styles/global.css'

type Props = {
	uiKit: UiKit
	onUiKitChange: (kit: UiKit) => void
}

export function FluentApp({ uiKit, onUiKitChange }: Props) {
	return (
		<FluentProvider theme={webLightTheme} style={{ height: '100%' }}>
			<App uiKit={uiKit} onUiKitChange={onUiKitChange} />
		</FluentProvider>
	)
}
