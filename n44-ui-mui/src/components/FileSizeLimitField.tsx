import { Box, MenuItem, TextField } from '@mui/material'
import { useEffect, useRef, useState } from 'react'

const UNIT_FACTORS = {
	B: 1,
	KB: 1024,
	MB: 1024 ** 2,
	GB: 1024 ** 3,
	TB: 1024 ** 4,
} as const

type SizeUnit = keyof typeof UNIT_FACTORS

type Props = {
	label: string
	hint: string
	unitLabel: string
	units: Record<SizeUnit, string>
	bytes: number | null
	nullable?: boolean
	defaultUnit: SizeUnit
	invalidMessage: string
	errorMessage?: string
	onChange: (bytes: number | null) => void
}

function displayValue(bytes: number | null, defaultUnit: SizeUnit): { text: string; unit: SizeUnit } {
	if (bytes == null) return { text: '', unit: defaultUnit }
	if (bytes === 0) return { text: '0', unit: 'B' }

	const units = Object.keys(UNIT_FACTORS) as SizeUnit[]
	for (let index = units.length - 1; index >= 0; index -= 1) {
		const unit = units[index]
		const factor = UNIT_FACTORS[unit]
		if (bytes % factor === 0) return { text: String(bytes / factor), unit }
	}
	return { text: String(bytes), unit: 'B' }
}

function toBytes(text: string, unit: SizeUnit): number | null {
	if (!text) return null
	const numeric = Number(text.replace(',', '.'))
	const bytes = numeric * UNIT_FACTORS[unit]
	return Number.isFinite(bytes) && bytes >= 0 && Number.isSafeInteger(bytes) ? bytes : null
}

export function FileSizeLimitField({
	label,
	hint,
	unitLabel,
	units,
	bytes,
	nullable = false,
	defaultUnit,
	invalidMessage,
	errorMessage,
	onChange,
}: Props) {
	const initial = displayValue(bytes, defaultUnit)
	const [text, setText] = useState(initial.text)
	const [unit, setUnit] = useState<SizeUnit>(initial.unit)
	const lastEmitted = useRef<number | null | undefined>(undefined)
	const parsedBytes = toBytes(text, unit)
	const inputInvalid = text !== '' && parsedBytes == null

	useEffect(() => {
		if (Object.is(bytes, lastEmitted.current)) return
		const next = displayValue(bytes, defaultUnit)
		setText(next.text)
		setUnit(next.unit)
	}, [bytes, defaultUnit])

	const emit = (next: number | null) => {
		lastEmitted.current = next
		onChange(next)
	}

	const handleTextChange = (nextText: string) => {
		if (!/^\d*(?:[.,]\d*)?$/.test(nextText)) return
		setText(nextText)
		const nextBytes = toBytes(nextText, unit)
		if (nextText === '') {
			if (nullable) emit(null)
		} else if (nextBytes != null) {
			emit(nextBytes)
		}
	}

	const handleUnitChange = (nextUnit: SizeUnit) => {
		setUnit(nextUnit)
		const nextBytes = toBytes(text, nextUnit)
		if (nextBytes != null) emit(nextBytes)
	}

	return (
		<Box
			sx={{
				display: 'grid',
				gridTemplateColumns: { xs: 'minmax(0, 1fr) 92px', sm: '260px 96px' },
				gap: 1,
				width: { xs: '100%', sm: 'fit-content' },
				maxWidth: '100%',
			}}
		>
			<TextField
				size="small"
				label={label}
				value={text}
				error={inputInvalid || !!errorMessage}
				helperText={inputInvalid ? invalidMessage : (errorMessage ?? hint)}
				onChange={(event) => handleTextChange(event.target.value)}
				onBlur={() => {
					if (text === '' && !nullable) {
						setText('0')
						emit(0)
					}
				}}
				slotProps={{ htmlInput: { inputMode: 'decimal' } }}
			/>
			<TextField
				select
				size="small"
				label={unitLabel}
				value={unit}
				onChange={(event) => handleUnitChange(event.target.value as SizeUnit)}
			>
				{(Object.keys(UNIT_FACTORS) as SizeUnit[]).map((option) => (
					<MenuItem key={option} value={option}>
						{units[option]}
					</MenuItem>
				))}
			</TextField>
		</Box>
	)
}
