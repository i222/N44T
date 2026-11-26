import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Autocomplete, Box, Chip, IconButton, TextField, Typography } from '@mui/material'
import { useState } from 'react'

type Props = {
	label: string
	hint?: string
	values: string[]
	placeholder?: string
	onChange: (values: string[]) => void
	compact?: boolean
	/** Approx. chip rows for the input area height. */
	minRows?: number
	/** Show ← → controls to reorder chips. */
	reorderable?: boolean
	moveEarlierAria?: string
	moveLaterAria?: string
}

const ROW_PX = 32

export function StringChipEditor({
	label,
	hint,
	values,
	placeholder,
	onChange,
	compact = false,
	minRows,
	reorderable = false,
	moveEarlierAria = 'Move earlier',
	moveLaterAria = 'Move later',
}: Props) {
	const [input, setInput] = useState('')

	const addValue = (raw: string) => {
		const next = raw.trim()
		if (!next || values.includes(next)) return
		onChange([...values, next])
		setInput('')
	}

	const moveValue = (index: number, delta: -1 | 1) => {
		const target = index + delta
		if (target < 0 || target >= values.length) return
		const next = [...values]
		;[next[index], next[target]] = [next[target], next[index]]
		onChange(next)
	}

	return (
		<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
			<Typography variant="caption" color="text.secondary">
				{label}
			</Typography>
			{hint ? (
				<Typography variant="caption" color="text.secondary" sx={{ mt: -0.25 }}>
					{hint}
				</Typography>
			) : null}
			<Autocomplete
				multiple
				freeSolo
				options={[]}
				value={values}
				inputValue={input}
				fullWidth={!compact}
				sx={compact ? { maxWidth: 320 } : undefined}
				onInputChange={(_, nextInput) => setInput(nextInput)}
				onChange={(_, nextValues) => {
					const normalized = nextValues
						.map((value) => value.trim())
						.filter((value, index, allValues) => value && allValues.indexOf(value) === index)
					onChange(normalized)
				}}
				onKeyDown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault()
						addValue(input)
					}
				}}
				renderTags={(tagValues, getTagProps) =>
					tagValues.map((value, index) => {
						const { key, ...tagProps } = getTagProps({ index })
						return (
							<Box
								key={key}
								sx={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
							>
								{reorderable
									? (
										<IconButton
											size="small"
											disabled={index === 0}
											aria-label={moveEarlierAria}
											onMouseDown={(e) => e.preventDefault()}
											onClick={() => moveValue(index, -1)}
											sx={{ p: 0.15 }}
										>
											<ChevronLeftIcon sx={{ fontSize: 16 }} />
										</IconButton>
									)
									: null}
								<Chip
									{...tagProps}
									size="small"
									label={value}
									color="primary"
									variant="outlined"
								/>
								{reorderable
									? (
										<IconButton
											size="small"
											disabled={index === tagValues.length - 1}
											aria-label={moveLaterAria}
											onMouseDown={(e) => e.preventDefault()}
											onClick={() => moveValue(index, 1)}
											sx={{ p: 0.15 }}
										>
											<ChevronRightIcon sx={{ fontSize: 16 }} />
										</IconButton>
									)
									: null}
							</Box>
						)
					})
				}
				renderInput={(params) => (
					<TextField
						{...params}
						size="small"
						placeholder={values.length === 0 ? placeholder : undefined}
						sx={
							minRows
								? {
									'& .MuiOutlinedInput-root': {
										minHeight: minRows * ROW_PX,
										alignItems: 'flex-start',
										py: 0.5,
									},
								}
								: undefined
						}
					/>
				)}
			/>
		</Box>
	)
}
