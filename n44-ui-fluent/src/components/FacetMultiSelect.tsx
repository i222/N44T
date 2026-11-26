import { Dropdown, makeStyles, mergeClasses, Option, tokens, Tooltip } from '@fluentui/react-components'
import { useI18n } from 'n44-ui-core'

const CLEAR = '__clear'
const CTRL_H = '32px'

const useStyles = makeStyles({
	root: {
		flex: '0 0 auto',
		height: CTRL_H,
		minWidth: 0,
		overflow: 'hidden',
		boxSizing: 'border-box',
		'& .fui-Dropdown': {
			width: '100%',
			minWidth: '0 !important',
			maxWidth: '100%',
			minHeight: CTRL_H,
			height: CTRL_H,
			boxSizing: 'border-box',
		},
		// Default `1fr` keeps the text column at min-content, so the value runs under the chevron.
		'& .fui-Dropdown__button': {
			gridTemplateColumns: 'minmax(0, 1fr) auto',
			minWidth: 0,
			overflow: 'hidden',
		},
	},
	valueText: {
		display: 'block',
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	clearOption: {
		fontWeight: 600,
		color: tokens.colorPaletteRedForeground1,
	},
})

function displayLabel(selected: string[], format?: (value: string) => string): string {
	if (selected.length === 0) return ''
	const shown = selected.slice(0, 2).map((value) => format?.(value) ?? value)
	return selected.length > 2 ? `${shown.join(', ')} +${selected.length - 2}` : shown.join(', ')
}

function tooltipLabel(selected: string[], format?: (value: string) => string): string {
	return selected.map((value) => format?.(value) ?? value).join(', ')
}

type Props = {
	ariaLabel: string
	placeholder: string
	options: string[]
	selected: string[]
	onChange: (selected: string[] | null) => void
	formatOption?: (value: string) => string
	width?: number | string
	className?: string
}

export function FacetMultiSelect({
	ariaLabel,
	placeholder,
	options,
	selected,
	onChange,
	formatOption,
	width,
	className,
}: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const tooltip = selected.length > 0 ? tooltipLabel(selected, formatOption) : ''
	const label = displayLabel(selected, formatOption)

	const control = (
		<div className={mergeClasses(styles.root, className)} style={width != null ? { width } : undefined}>
			<Dropdown
				aria-label={ariaLabel}
				placeholder={placeholder}
				multiselect
				size="small"
				value={label}
				button={{ children: <span className={styles.valueText}>{label || placeholder}</span> }}
				selectedOptions={selected}
				onOptionSelect={(_, data) =>
					data.optionValue === CLEAR
						? onChange(null)
						: onChange(
							data.selectedOptions.filter((value) => value !== CLEAR).length
								? data.selectedOptions.filter((value) => value !== CLEAR)
								: null,
						)}
			>
				<Option value={CLEAR} text={t.filter.clear} className={styles.clearOption}>
					{t.filter.clear}
				</Option>
				{options.map((value) => (
					<Option key={value} value={value} text={formatOption?.(value) ?? value}>
						{formatOption?.(value) ?? value}
					</Option>
				))}
			</Dropdown>
		</div>
	)

	if (!tooltip) return control

	return (
		<Tooltip
			content={tooltip}
			relationship="description"
			// Falling back sideways keeps the tooltip clear of the open listbox below.
			positioning={{ position: 'above', align: 'start', fallbackPositions: ['after-top', 'before-top'] }}
		>
			{control}
		</Tooltip>
	)
}
