import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import type { UiKit } from 'n44-ui-core'

type Props = {
	value: UiKit
	onChange: (kit: UiKit) => void
}

export function UiKitSwitcher({ value, onChange }: Props) {
	return (
		<ToggleButtonGroup
			size="small"
			exclusive
			value={value}
			onChange={(_e, next: UiKit | null) => {
				if (next) onChange(next)
			}}
		>
			<ToggleButton value="fluent">Fluent UI</ToggleButton>
			<ToggleButton value="mui">MUI</ToggleButton>
		</ToggleButtonGroup>
	)
}
