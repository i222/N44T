import { ToggleButton } from '@fluentui/react-components'
import { type Locale, useI18n } from 'n44-ui-core'

type Props = {
	value: Locale
	onChange: (locale: Locale) => void
}

export function LocaleSwitcher({ value, onChange }: Props) {
	const { t } = useI18n()

	return (
		<div style={{ display: 'flex', gap: '4px' }}>
			<ToggleButton checked={value === 'en'} onClick={() => onChange('en')}>
				{t.locale.en}
			</ToggleButton>
			<ToggleButton checked={value === 'ru'} onClick={() => onChange('ru')}>
				{t.locale.ru}
			</ToggleButton>
		</div>
	)
}
