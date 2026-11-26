import { makeStyles, mergeClasses, Text, tokens, Tooltip } from '@fluentui/react-components'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useRef } from 'react'
import {
	type AFileListItem,
	type AFileSortBy,
	type AFileSortDir,
	formatBytes,
	formatMonthYear,
	formatUnix,
	mimeLabel,
	useI18n,
} from 'n44-ui-core'

const ROW_H = 32
const HEADER_H = 28
/** Date cols wide enough for «Jul 2024» without clipping. */
const GRID_COLS = 'minmax(0, 1fr) 92px 68px 74px 74px 56px'

const useStyles = makeStyles({
	root: {
		height: '100%',
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
		backgroundColor: tokens.colorNeutralBackground1,
	},
	header: {
		display: 'grid',
		gridTemplateColumns: GRID_COLS,
		alignItems: 'center',
		gap: '8px',
		height: `${HEADER_H}px`,
		padding: '0 10px',
		borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
		backgroundColor: tokens.colorNeutralBackground2,
		flexShrink: 0,
		boxSizing: 'border-box',
	},
	headerBtn: {
		appearance: 'none',
		border: 'none',
		background: 'transparent',
		padding: 0,
		margin: 0,
		textAlign: 'left',
		cursor: 'pointer',
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
		fontWeight: 600,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		':hover': {
			color: tokens.colorNeutralForeground1,
		},
	},
	headerActive: {
		color: tokens.colorBrandForeground1,
	},
	scroll: {
		flex: 1,
		minHeight: 0,
		overflow: 'auto',
	},
	row: {
		display: 'grid',
		gridTemplateColumns: GRID_COLS,
		alignItems: 'center',
		gap: '8px',
		height: `${ROW_H}px`,
		padding: '0 10px',
		borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
		cursor: 'pointer',
		boxSizing: 'border-box',
	},
	rowSelected: {
		backgroundColor: tokens.colorBrandBackground2,
	},
	offline: {
		opacity: 0.55,
	},
	name: {
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	meta: {
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	date: {
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
		fontVariantNumeric: 'tabular-nums',
		fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
		whiteSpace: 'nowrap',
		overflow: 'visible',
	},
})

type Props = {
	items: AFileListItem[]
	selectedUuid: string | null
	sortBy: AFileSortBy
	sortDir: AFileSortDir
	onSort: (by: AFileSortBy) => void
	onSelect: (uuid: string) => void
}

function sortMark(active: boolean, dir: AFileSortDir): string {
	if (!active) return ''
	return dir === 'asc' ? ' ↑' : ' ↓'
}

export function AFileList({ items, selectedUuid, sortBy, sortDir, onSort, onSelect }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const parentRef = useRef<HTMLDivElement>(null)
	const virtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_H,
		overscan: 16,
	})

	const header = (col: AFileSortBy, label: string) => (
		<button
			type="button"
			className={mergeClasses(styles.headerBtn, sortBy === col && styles.headerActive)}
			onClick={() => onSort(col)}
		>
			{label}
			{sortMark(sortBy === col, sortDir)}
		</button>
	)

	return (
		<div className={styles.root}>
			<div className={styles.header}>
				{header('name', t.list.colName)}
				{header('mime', t.list.colMime)}
				{header('size', t.list.colSize)}
				{header('created', t.list.colCreated)}
				{header('modified', t.list.colModified)}
				{header('instances', t.list.colInstances)}
			</div>
			<div ref={parentRef} className={styles.scroll}>
				<div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
					{virtualizer.getVirtualItems().map((vr) => {
						const item = items[vr.index]
						return (
							<div
								key={item.uuid}
								className={mergeClasses(
									styles.row,
									selectedUuid === item.uuid && styles.rowSelected,
									!item.is_online && styles.offline,
								)}
								style={{
									position: 'absolute',
									top: 0,
									left: 0,
									width: '100%',
									transform: `translateY(${vr.start}px)`,
								}}
								onClick={() => onSelect(item.uuid)}
							>
								<Text className={styles.name} weight="semibold">
									{item.name}
								</Text>
								<span className={styles.meta} title={item.mime_type ?? undefined}>
									{mimeLabel(item.mime_type)}
								</span>
								<span className={styles.meta}>{formatBytes(item.logical_size)}</span>
								<Tooltip content={formatUnix(item.created_at)} relationship="description">
									<span className={styles.date}>{formatMonthYear(item.created_at)}</span>
								</Tooltip>
								<Tooltip content={formatUnix(item.modified_at)} relationship="description">
									<span className={styles.date}>{formatMonthYear(item.modified_at)}</span>
								</Tooltip>
								<span className={styles.meta}>
									{item.instance_count} ({item.online_instance_count})
								</span>
							</div>
						)
					})}
				</div>
			</div>
		</div>
	)
}
