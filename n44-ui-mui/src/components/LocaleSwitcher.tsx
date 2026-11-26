import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import { type Locale, useI18n } from 'n44-ui-core'

type Props = {
	value: Locale
	onChange: (locale: Locale) => void
}

export function LocaleSwitcher({ value, onChange }: Props) {
	const { t } = useI18n()

	return (
		<ToggleButtonGroup
			size="small"
			exclusive
			value={value}
			onChange={(_e, next: Locale | null) => {
				if (next) onChange(next)
			}}
		>
			<ToggleButton value="en">{t.locale.en}</ToggleButton>
			<ToggleButton value="ru">{t.locale.ru}</ToggleButton>
		</ToggleButtonGroup>
	)
}
