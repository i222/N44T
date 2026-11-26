import { MenuItem, Select, Tooltip, type SelectChangeEvent } from '@mui/material'
import { styled } from '@mui/material/styles'
import { useI18n } from 'n44-ui-core'

const CLEAR = '__clear'

const StyledSelect = styled(Select<string[]>)({
	height: 32,
	'& .MuiSelect-select': {
		boxSizing: 'border-box',
		height: 32,
		minHeight: '32px !important',
		paddingTop: 4,
		paddingBottom: 4,
		lineHeight: '24px',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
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
	width = 128,
	className,
}: Props) {
	const { t } = useI18n()
	const tooltip = selected.length > 0 ? tooltipLabel(selected, formatOption) : ''
	const control = (
		<StyledSelect
			multiple
			size="small"
			displayEmpty
			className={className}
			sx={{ width }}
			value={selected}
			inputProps={{ 'aria-label': ariaLabel }}
			renderValue={(values) => displayLabel(values as string[], formatOption) || placeholder}
			onChange={(event: SelectChangeEvent<string[]>) => {
				const raw = event.target.value
				const values = typeof raw === 'string' ? raw.split(',') : raw
				if (values.includes(CLEAR)) {
					onChange(null)
					return
				}
				onChange(values.length ? values : null)
			}}
		>
			<MenuItem value={CLEAR} sx={{ fontWeight: 600, color: 'error.main' }}>
				{t.filter.clear}
			</MenuItem>
			{options.map((value) => (
				<MenuItem key={value} value={value}>
					{formatOption?.(value) ?? value}
				</MenuItem>
			))}
		</StyledSelect>
	)

	if (!tooltip) return control

	return (
		<Tooltip
			title={tooltip}
			placement="top"
			slotProps={{
				// Falling back sideways keeps the tooltip clear of the open listbox below.
				popper: { modifiers: [{ name: 'flip', options: { fallbackPlacements: ['right', 'left'] } }] },
			}}
		>
			<span>{control}</span>
		</Tooltip>
	)
}
