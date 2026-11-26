import { ToggleButton } from '@fluentui/react-components'
import type { UiKit } from 'n44-ui-core'

type Props = {
	value: UiKit
	onChange: (kit: UiKit) => void
}

export function UiKitSwitcher({ value, onChange }: Props) {
	return (
		<div style={{ display: 'flex', gap: '4px' }}>
			<ToggleButton checked={value === 'fluent'} onClick={() => onChange('fluent')}>
				Fluent UI
			</ToggleButton>
			<ToggleButton checked={value === 'mui'} onClick={() => onChange('mui')}>
				MUI
			</ToggleButton>
		</div>
	)
}
