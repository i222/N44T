import CalendarMonthOutlined from '@mui/icons-material/CalendarMonthOutlined'
import FilterAltOffOutlined from '@mui/icons-material/FilterAltOffOutlined'
import { Box, Button, IconButton, Popover, TextField, Tooltip, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'
import { dateInputToUnix, unixToDateInput, useI18n } from 'n44-ui-core'
import { useState } from 'react'

const PopoverContent = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(2.5),
	minWidth: 380,
	padding: theme.spacing(2.5),
}))

const RangeRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
}))

type Range = {
	from: number | null | undefined
	to: number | null | undefined
}

type Props = {
	created: Range
	modified: Range
	onChangeCreated: (from: number | null, to: number | null) => void
	onChangeModified: (from: number | null, to: number | null) => void
}

function RangeSection({
	title,
	fromLabel,
	toLabel,
	from,
	to,
	onChange,
}: {
	title: string
	fromLabel: string
	toLabel: string
	from: number | null | undefined
	to: number | null | undefined
	onChange: (from: number | null, to: number | null) => void
}) {
	return (
		<Box>
			<Typography variant="subtitle2" fontWeight={600} gutterBottom>
				{title}
			</Typography>
			<RangeRow>
				<TextField
					type="date"
					size="small"
					label={fromLabel}
					InputLabelProps={{ shrink: true }}
					value={unixToDateInput(from)}
					onChange={(event) => onChange(dateInputToUnix(event.target.value, false), to ?? null)}
					sx={{ flex: 1, minWidth: 0 }}
				/>
				<Typography variant="body2" color="text.secondary">
					—
				</Typography>
				<TextField
					type="date"
					size="small"
					label={toLabel}
					InputLabelProps={{ shrink: true }}
					value={unixToDateInput(to)}
					onChange={(event) => onChange(from ?? null, dateInputToUnix(event.target.value, true))}
					sx={{ flex: 1, minWidth: 0 }}
				/>
			</RangeRow>
		</Box>
	)
}

export function DateRangeButton({ created, modified, onChangeCreated, onChangeModified }: Props) {
	const { t } = useI18n()
	const [anchor, setAnchor] = useState<HTMLElement | null>(null)
	const active = created.from != null || created.to != null || modified.from != null || modified.to != null

	const formatShort = (seconds: number): string => {
		const date = new Date(seconds * 1000)
		return `${t.dateRange.months[date.getMonth()]} ${date.getFullYear()}`
	}
	const summary = (range: Range): string => {
		if (range.from != null && range.to != null) return t.dateRange.range(formatShort(range.from), formatShort(range.to))
		if (range.from != null) return t.dateRange.fromDate(formatShort(range.from))
		if (range.to != null) return t.dateRange.toDate(formatShort(range.to))
		return ''
	}
	const parts = [
		summary(created) && `${t.dateRange.createdPrefix} ${summary(created)}`,
		summary(modified) && `${t.dateRange.modifiedPrefix} ${summary(modified)}`,
	].filter(Boolean)
	const label = parts.length > 0 ? parts.join(' · ') : t.dateRange.filterTooltip

	return (
		<>
			<Tooltip title={label}>
				<IconButton
					color={active ? 'primary' : 'default'}
					aria-label={label}
					onClick={(event) => setAnchor(event.currentTarget)}
				>
					<CalendarMonthOutlined fontSize="small" />
				</IconButton>
			</Tooltip>
			<Popover
				open={Boolean(anchor)}
				anchorEl={anchor}
				anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
				onClose={() => setAnchor(null)}
			>
				<PopoverContent>
					<RangeSection
						title={t.dateRange.created}
						fromLabel={t.dateRange.from}
						toLabel={t.dateRange.to}
						from={created.from}
						to={created.to}
						onChange={onChangeCreated}
					/>
					<RangeSection
						title={t.dateRange.modified}
						fromLabel={t.dateRange.from}
						toLabel={t.dateRange.to}
						from={modified.from}
						to={modified.to}
						onChange={onChangeModified}
					/>
					<Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
						<Button
							size="small"
							startIcon={<FilterAltOffOutlined fontSize="small" />}
							disabled={!active}
							onClick={() => {
								onChangeCreated(null, null)
								onChangeModified(null, null)
							}}
						>
							{t.dateRange.reset}
						</Button>
					</Box>
				</PopoverContent>
			</Popover>
		</>
	)
}
