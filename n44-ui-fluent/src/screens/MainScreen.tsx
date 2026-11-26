import { makeStyles, MessageBar, MessageBarBody, Spinner, Text, tokens, Toolbar, ToolbarButton } from '@fluentui/react-components'
import { ArrowLeftRegular, DatabaseRegular, SearchRegular, SettingsRegular } from '@fluentui/react-icons'
import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useRef, useState } from 'react'
import { AFileList } from '../components/AFileList'
import { DetailPanel } from '../components/DetailPanel'
import { FilterBar } from '../components/FilterBar'
import { ScanDialog } from '../components/ScanDialog'
import { VolumesPanel } from '../components/VolumesPanel'
import {
	type AFileFilter,
	type AFileListItem,
	type AFileSortBy,
	type AFileSortDir,
	closeDatabase,
	currentDatabase,
	type DbListEntry,
	type FilterFacets,
	getFilterFacets,
	ingestJsonlFile,
	listAfileItems,
	pickJsonlFile,
	useI18n,
} from 'n44-ui-core'

const DETAIL_MIN = 280
const DETAIL_MAX = 720
const DETAIL_DEFAULT = 360

const useStyles = makeStyles({
	root: {
		height: '100%',
		display: 'flex',
		flexDirection: 'column',
		minHeight: 0,
	},
	body: {
		flex: 1,
		minHeight: 0,
		display: 'grid',
		overflow: 'hidden',
	},
	left: {
		minWidth: 0,
		minHeight: 0,
		display: 'flex',
		flexDirection: 'column',
		overflow: 'hidden',
	},
	listPane: {
		flex: 1,
		minHeight: 0,
		position: 'relative',
		overflow: 'hidden',
	},
	listFill: {
		position: 'absolute',
		inset: 0,
	},
	status: {
		padding: '4px 10px',
		borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
		flexShrink: 0,
	},
	splitter: {
		width: '5px',
		cursor: 'col-resize',
		backgroundColor: tokens.colorNeutralStroke2,
		flexShrink: 0,
		':hover': {
			backgroundColor: tokens.colorBrandBackground,
		},
	},
	detailWrap: {
		minWidth: 0,
		minHeight: 0,
		overflow: 'hidden',
	},
	overlay: {
		position: 'absolute',
		inset: 0,
		backgroundColor: tokens.colorNeutralBackground1,
		zIndex: 2,
	},
	relative: {
		position: 'relative',
		flex: 1,
		minHeight: 0,
		display: 'flex',
		flexDirection: 'column',
		overflow: 'hidden',
	},
	toolbarMeta: {
		display: 'flex',
		alignItems: 'center',
		gap: '10px',
		paddingLeft: '4px',
		paddingRight: '12px',
		minWidth: 0,
	},
	toolbarStats: {
		whiteSpace: 'nowrap',
		color: tokens.colorNeutralForeground2,
	},
	toolbarDbName: {
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		maxWidth: '220px',
		color: tokens.colorNeutralForeground3,
	},
	toolbarSpacer: {
		flex: 1,
	},
})

type Props = {
	db: DbListEntry
	onSwitchDb: () => void
	onOpenSettings: () => void
}

const emptyFacets: FilterFacets = { media_types: [], mime_types: [], extensions: [], tags: [] }

function clampDetailWidth(width: number, containerWidth: number): number {
	const maxByContainer = Math.max(DETAIL_MIN, containerWidth - 320)
	return Math.min(DETAIL_MAX, maxByContainer, Math.max(DETAIL_MIN, width))
}

function dbNameWithoutExt(fileName: string): string {
	return fileName.replace(/\.sqlite$/i, '')
}

export function MainScreen({ db, onSwitchDb, onOpenSettings }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const bodyRef = useRef<HTMLDivElement>(null)
	const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)
	const [detailWidth, setDetailWidth] = useState(DETAIL_DEFAULT)
	const [filter, setFilter] = useState<AFileFilter>({ sort_by: 'name', sort_dir: 'asc' })
	const [facets, setFacets] = useState<FilterFacets>(emptyFacets)
	const [items, setItems] = useState<AFileListItem[]>([])
	const [totalCount, setTotalCount] = useState(db.stats?.afile_count ?? 0)
	const [selected, setSelected] = useState<string | null>(null)
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [showVolumes, setShowVolumes] = useState(false)
	const [showScan, setShowScan] = useState(false)
	const [ingestMsg, setIngestMsg] = useState<string | null>(null)
	const [detailRefreshKey, setDetailRefreshKey] = useState(0)
	const selectedRef = useRef<string | null>(null)
	selectedRef.current = selected
	const loadedOnceRef = useRef(false)

	const reload = useCallback(async () => {
		setError(null)
		// Only block the list with a spinner on the very first load.
		if (!loadedOnceRef.current) setLoading(true)
		try {
			const [list, nextFacets, current] = await Promise.all([
				listAfileItems(filter),
				getFilterFacets(),
				currentDatabase(),
			])
			setItems(list)
			setFacets(nextFacets)
			if (current?.stats) setTotalCount(current.stats.afile_count)
			loadedOnceRef.current = true
			const sel = selectedRef.current
			if (sel && !list.some((i) => i.uuid === sel)) {
				setSelected(null)
			}
		} catch (e) {
			setError(String(e))
		} finally {
			setLoading(false)
		}
	}, [filter])

	const onVolumesChanged = useCallback(() => {
		setDetailRefreshKey((n) => n + 1)
		void reload()
	}, [reload])

	useEffect(() => {
		void reload()
	}, [reload])

	useEffect(() => {
		const onMove = (e: MouseEvent) => {
			const drag = dragRef.current
			const body = bodyRef.current
			if (!drag || !body) return
			const delta = drag.startX - e.clientX
			const next = clampDetailWidth(drag.startWidth + delta, body.clientWidth)
			setDetailWidth(next)
		}
		const onUp = () => {
			dragRef.current = null
			document.body.style.cursor = ''
			document.body.style.userSelect = ''
		}
		window.addEventListener('mousemove', onMove)
		window.addEventListener('mouseup', onUp)
		return () => {
			window.removeEventListener('mousemove', onMove)
			window.removeEventListener('mouseup', onUp)
		}
	}, [])

	const onSplitterDown = (e: ReactMouseEvent) => {
		e.preventDefault()
		dragRef.current = { startX: e.clientX, startWidth: detailWidth }
		document.body.style.cursor = 'col-resize'
		document.body.style.userSelect = 'none'
	}

	const switchDb = async () => {
		await closeDatabase()
		onSwitchDb()
	}

	const onImportJsonl = async (): Promise<boolean> => {
		const path = await pickJsonlFile()
		if (!path) return false
		setIngestMsg(null)
		const stats = await ingestJsonlFile(path)
		setIngestMsg(
			t.main.importStats(
				stats.records_seen,
				stats.afiles_created,
				stats.instances_created,
				stats.instances_skipped,
			),
		)
		await reload()
		return true
	}

	const onScanCompleted = useCallback(() => {
		setIngestMsg(t.main.scanComplete)
		void reload()
	}, [reload, t])

	const onSort = (by: AFileSortBy) => {
		setFilter((prev) => {
			const cur = (prev.sort_by ?? 'name') as AFileSortBy
			const dir = (prev.sort_dir ?? 'asc') as AFileSortDir
			if (cur === by) {
				return { ...prev, sort_by: by, sort_dir: dir === 'asc' ? 'desc' : 'asc' }
			}
			return { ...prev, sort_by: by, sort_dir: 'asc' }
		})
	}

	const sortBy = (filter.sort_by ?? 'name') as AFileSortBy
	const sortDir = (filter.sort_dir ?? 'asc') as AFileSortDir
	// Selection multi-select comes later — show 0 for now.
	const selectedCount = 0
	const filteredCount = items.length

	return (
		<div className={styles.root}>
			<Toolbar aria-label={t.main.toolbarAria} style={{ borderBottom: `1px solid ${tokens.colorNeutralStroke2}` }}>
				<ToolbarButton icon={<ArrowLeftRegular />} onClick={() => void switchDb()}>
					{t.main.database}
				</ToolbarButton>
				<div className={styles.toolbarMeta}>
					<Text size={200} className={styles.toolbarStats}>
						{totalCount} - {selectedCount}/{filteredCount}
					</Text>
					<Text size={200} className={styles.toolbarDbName} title={db.file_name}>
						{dbNameWithoutExt(db.file_name)}
					</Text>
				</div>
				<div className={styles.toolbarSpacer} />
				<ToolbarButton icon={<DatabaseRegular />} onClick={() => setShowVolumes(true)}>
					{t.main.volumes}
				</ToolbarButton>
				<ToolbarButton icon={<SearchRegular />} onClick={() => setShowScan(true)}>
					{t.main.scan}
				</ToolbarButton>
				<ToolbarButton icon={<SettingsRegular />} onClick={onOpenSettings}>
					{t.main.settings}
				</ToolbarButton>
			</Toolbar>

			{(error || ingestMsg) && (
				<div style={{ padding: '6px 10px', flexShrink: 0 }}>
					{error && (
						<MessageBar intent="error">
							<MessageBarBody>{error}</MessageBarBody>
						</MessageBar>
					)}
					{ingestMsg && (
						<MessageBar intent="success">
							<MessageBarBody>{ingestMsg}</MessageBarBody>
						</MessageBar>
					)}
				</div>
			)}

			<div className={styles.relative}>
				{showVolumes
					? (
						<div className={styles.overlay}>
							<VolumesPanel
								onClose={() => setShowVolumes(false)}
								onChanged={onVolumesChanged}
							/>
						</div>
					)
					: null}

				<div
					ref={bodyRef}
					className={styles.body}
					style={{ gridTemplateColumns: `minmax(320px, 1fr) 5px ${detailWidth}px` }}
				>
					<div className={styles.left}>
						<FilterBar filter={filter} facets={facets} onChange={setFilter} />
						<div className={styles.listPane}>
							<div className={styles.listFill}>
								{loading && items.length === 0 ? <Spinner style={{ margin: 24 }} label={t.main.loadingList} /> : (
									<AFileList
										items={items}
										selectedUuid={selected}
										sortBy={sortBy}
										sortDir={sortDir}
										onSort={onSort}
										onSelect={setSelected}
									/>
								)}
							</div>
						</div>
						<div className={styles.status}>
							{t.main.statusLine}
						</div>
					</div>
					<div
						className={styles.splitter}
						role="separator"
						aria-orientation="vertical"
						aria-label={t.main.resizeSplitterAria}
						onMouseDown={onSplitterDown}
					/>
					<div className={styles.detailWrap}>
						<DetailPanel
							uuid={selected}
							refreshKey={detailRefreshKey}
							onChanged={() => void reload()}
						/>
					</div>
				</div>
			</div>

			<ScanDialog
				open={showScan}
				onClose={() => setShowScan(false)}
				onCompleted={onScanCompleted}
				onImportJsonl={onImportJsonl}
			/>
		</div>
	)
}
