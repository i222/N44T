import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import type { UiKit } from 'n44-ui-core'
import { App } from './App'
import './styles/global.css'
import { theme } from './theme'

type Props = {
	uiKit: UiKit
	onUiKitChange: (kit: UiKit) => void
}

export function MuiApp({ uiKit, onUiKitChange }: Props) {
	return (
		<ThemeProvider theme={theme}>
			<CssBaseline />
			<App uiKit={uiKit} onUiKitChange={onUiKitChange} />
		</ThemeProvider>
	)
}
