import { Button, makeStyles, Popover, PopoverSurface, PopoverTrigger, tokens, Tooltip } from '@fluentui/react-components'
import { ArrowResetRegular, CalendarClockRegular } from '@fluentui/react-icons'
import { dateInputToUnix, unixToDateInput, useI18n } from 'n44-ui-core'

const useStyles = makeStyles({
	btn: {
		minWidth: '32px',
		width: '32px',
		height: '32px',
		padding: 0,
		flex: '0 0 auto',
		boxSizing: 'border-box',
	},
	surface: {
		display: 'flex',
		flexDirection: 'column',
		gap: '14px',
		padding: '14px 16px',
		minWidth: '360px',
	},
	section: {
		display: 'flex',
		flexDirection: 'column',
		gap: '8px',
	},
	title: {
		fontSize: '13px',
		fontWeight: 600,
		color: tokens.colorNeutralForeground1,
		lineHeight: '18px',
	},
	rangeRow: {
		display: 'flex',
		alignItems: 'flex-end',
		gap: '8px',
	},
	dateField: {
		flex: 1,
		minWidth: 0,
		display: 'flex',
		flexDirection: 'column',
		gap: '4px',
	},
	label: {
		fontSize: '12px',
		color: tokens.colorNeutralForeground3,
		lineHeight: '16px',
	},
	separator: {
		flex: '0 0 auto',
		paddingBottom: '8px',
		fontSize: '13px',
		color: tokens.colorNeutralForeground3,
		lineHeight: '16px',
	},
	dateInput: {
		height: '32px',
		font: 'inherit',
		padding: '0 8px',
		boxSizing: 'border-box',
		width: '100%',
		borderRadius: tokens.borderRadiusMedium,
		border: `1px solid ${tokens.colorNeutralStroke1}`,
		backgroundColor: tokens.colorNeutralBackground1,
		color: tokens.colorNeutralForeground1,
	},
	actions: {
		display: 'flex',
		justifyContent: 'flex-end',
		gap: '6px',
	},
})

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
	const styles = useStyles()
	return (
		<div className={styles.section}>
			<span className={styles.title}>{title}</span>
			<div className={styles.rangeRow}>
				<label className={styles.dateField}>
					<span className={styles.label}>{fromLabel}</span>
					<input
						className={styles.dateInput}
						type="date"
						value={unixToDateInput(from)}
						onChange={(event) => onChange(dateInputToUnix(event.target.value, false), to ?? null)}
					/>
				</label>
				<span className={styles.separator} aria-hidden="true">
					—
				</span>
				<label className={styles.dateField}>
					<span className={styles.label}>{toLabel}</span>
					<input
						className={styles.dateInput}
						type="date"
						value={unixToDateInput(to)}
						onChange={(event) => onChange(from ?? null, dateInputToUnix(event.target.value, true))}
					/>
				</label>
			</div>
		</div>
	)
}

export function DateRangeButton({ created, modified, onChangeCreated, onChangeModified }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const createdActive = created.from != null || created.to != null
	const modifiedActive = modified.from != null || modified.to != null
	const active = createdActive || modifiedActive

	const formatShort = (sec: number): string => {
		const d = new Date(sec * 1000)
		return `${t.dateRange.months[d.getMonth()]} ${d.getFullYear()}`
	}

	const summary = (from: number | null | undefined, to: number | null | undefined): string => {
		if (from == null && to == null) return ''
		if (from != null && to != null) return t.dateRange.range(formatShort(from), formatShort(to))
		if (from != null) return t.dateRange.fromDate(formatShort(from))
		if (to != null) return t.dateRange.toDate(formatShort(to))
		return ''
	}

	const parts: string[] = []
	const createdText = summary(created.from, created.to)
	const modifiedText = summary(modified.from, modified.to)
	if (createdText) parts.push(`${t.dateRange.createdPrefix} ${createdText}`)
	if (modifiedText) parts.push(`${t.dateRange.modifiedPrefix} ${modifiedText}`)
	const tip = parts.length > 0 ? parts.join(' · ') : t.dateRange.filterTooltip

	return (
		<Popover positioning="below-start">
			<PopoverTrigger disableButtonEnhancement>
				<Tooltip content={tip} relationship="label">
					<Button
						className={styles.btn}
						appearance={active ? 'primary' : 'secondary'}
						icon={<CalendarClockRegular />}
						aria-label={tip}
					/>
				</Tooltip>
			</PopoverTrigger>
			<PopoverSurface>
				<div className={styles.surface}>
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
					<div className={styles.actions}>
						<Button
							size="small"
							appearance="subtle"
							icon={<ArrowResetRegular />}
							disabled={!active}
							onClick={() => {
								onChangeCreated(null, null)
								onChangeModified(null, null)
							}}
						>
							{t.dateRange.reset}
						</Button>
					</div>
				</div>
			</PopoverSurface>
		</Popover>
	)
}
