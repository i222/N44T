import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined'
import DnsOutlined from '@mui/icons-material/DnsOutlined'
import SearchOutlined from '@mui/icons-material/SearchOutlined'
import SettingsOutlined from '@mui/icons-material/SettingsOutlined'
import { Alert, AppBar, Box, Button, CircularProgress, Toolbar } from '@mui/material'
import { styled } from '@mui/material/styles'
import {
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
import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AFileGroupTree, type PanelFocus } from '../components/AFileGroupTree'
import { AFileList } from '../components/AFileList'
import { DetailPanel } from '../components/DetailPanel'
import { MainFooter } from '../components/MainFooter'
import { MainToolbar, type ViewMode } from '../components/MainToolbar'
import { ScanDialog } from '../components/ScanDialog'
import { SelectionPanel } from '../components/SelectionPanel'
import { SidePanel } from '../components/SidePanel'
import { VolumesPanel } from '../components/VolumesPanel'
import { connectItemsForSelection, type GroupBy } from '../lib/groupTree'
import {
	type GroupPreset,
	loadGroupPresets,
} from '../lib/groupPresets'
import { applyHideLayer, countHiddenItems } from '../lib/hideRules'
import { countIncludeFilterDimensions, resetIncludeFilter } from '../lib/includeFilter'
import {
	DEFAULT_GROUP,
	loadMainViewPrefs,
	saveMainViewPrefs,
} from '../lib/mainViewPrefs'
import { loadSidePanelMode, saveSidePanelMode, type SidePanelMode } from '../lib/sidePanelMode'

const DETAIL_MIN = 280
const DETAIL_MAX = 720
const DETAIL_DEFAULT = 360

const Root = styled(Box)({
	height: '100%',
	minHeight: 0,
	display: 'flex',
	flexDirection: 'column',
})

const TopBar = styled(AppBar)(({ theme }) => ({
	position: 'static',
	color: theme.palette.text.primary,
	backgroundColor: theme.palette.background.paper,
	borderBottom: `1px solid ${theme.palette.divider}`,
}))

const ToolbarSpacer = styled(Box)({
	flex: 1,
})

const NoticeArea = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	padding: theme.spacing(1.5, 2.5),
	flexShrink: 0,
}))

const WorkArea = styled(Box)({
	position: 'relative',
	flex: 1,
	minHeight: 0,
	overflow: 'hidden',
	display: 'flex',
	flexDirection: 'column',
})

const Body = styled(Box)({
	flex: 1,
	minHeight: 0,
	display: 'grid',
	gridTemplateRows: 'minmax(0, 1fr)',
	overflow: 'hidden',
})

const DataColumn = styled(Box)({
	minWidth: 0,
	minHeight: 0,
	height: '100%',
	display: 'flex',
	flexDirection: 'column',
	overflow: 'hidden',
})

const ListPane = styled(Box)({
	position: 'relative',
	flex: 1,
	minHeight: 0,
	overflow: 'hidden',
})

const ListFill = styled(Box)({
	position: 'absolute',
	inset: 0,
})

const Splitter = styled(Box)(({ theme }) => ({
	width: 5,
	cursor: 'col-resize',
	flexShrink: 0,
	backgroundColor: theme.palette.divider,
	'&:hover': {
		backgroundColor: theme.palette.primary.main,
	},
}))

const PanelWrap = styled(Box)({
	minWidth: 0,
	minHeight: 0,
	height: '100%',
	overflow: 'hidden',
	display: 'flex',
	flexDirection: 'column',
})

const Overlay = styled(Box)(({ theme }) => ({
	position: 'absolute',
	inset: 0,
	zIndex: 2,
	backgroundColor: theme.palette.background.paper,
}))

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

function dbNameWithoutExtension(fileName: string): string {
	return fileName.replace(/\.sqlite$/i, '')
}

export function MainScreen({ db, onSwitchDb, onOpenSettings }: Props) {
	const { t } = useI18n()
	const bodyRef = useRef<HTMLDivElement>(null)
	const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)
	const selectedRef = useRef<string | null>(null)
	const loadedOnceRef = useRef(false)
	const [boot] = useState(loadMainViewPrefs)

	const [detailWidth, setDetailWidth] = useState(DETAIL_DEFAULT)
	const [filter, setFilter] = useState(boot.filter)
	const [facets, setFacets] = useState<FilterFacets>(emptyFacets)
	const [items, setItems] = useState<AFileListItem[]>([])
	const [totalCount, setTotalCount] = useState(db.stats?.afile_count ?? 0)
	const [selectedUuid, setSelectedUuid] = useState<string | null>(null)
	const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
	const [panelFocus, setPanelFocus] = useState<PanelFocus>(null)
	const [viewMode, setViewMode] = useState<ViewMode>(boot.viewMode)
	const [groupBy, setGroupBy] = useState<GroupBy>(boot.groupBy)
	const [groupPresets, setGroupPresets] = useState<GroupPreset[]>(() => loadGroupPresets())
	const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
	const [hideRules, setHideRules] = useState(boot.hideRules)
	const [hideEnabled, setHideEnabled] = useState(boot.hideEnabled)
	const [sidePanelMode, setSidePanelMode] = useState<SidePanelMode>(() => loadSidePanelMode())
	const [loading, setLoading] = useState(true)
	const [error, setError] = useState<string | null>(null)
	const [showVolumes, setShowVolumes] = useState(false)
	const [showScan, setShowScan] = useState(false)
	const [ingestMessage, setIngestMessage] = useState<string | null>(null)
	const [detailRefreshKey, setDetailRefreshKey] = useState(0)
	selectedRef.current = selectedUuid

	const visibleItems = useMemo(
		() => applyHideLayer(items, hideRules, hideEnabled),
		[items, hideRules, hideEnabled],
	)

	const filtersApplied = useMemo(() => countIncludeFilterDimensions(filter), [filter])
	const hiddenCount = useMemo(
		() => countHiddenItems(items, hideRules, hideEnabled),
		[items, hideRules, hideEnabled],
	)

	useEffect(() => {
		saveMainViewPrefs({ filter, hideRules, hideEnabled, viewMode, groupBy })
	}, [filter, hideRules, hideEnabled, viewMode, groupBy])

	const selectedCount = viewMode === 'table' ? (selectedUuid ? 1 : 0) : selectedIds.size

	const selectionUuids = useMemo(() => {
		if (viewMode === 'table') return [] as string[]
		if (panelFocus?.kind === 'group') return panelFocus.fileUuids
		return [...selectedIds]
	}, [viewMode, panelFocus, selectedIds])

	const selectionLabel = panelFocus?.kind === 'group' ? panelFocus.label : null
	const selectionConnectItems = useMemo(
		() =>
			viewMode === 'group' && selectionUuids.length > 0
				? connectItemsForSelection(items, selectionUuids, groupBy, {
					empty: t.group.empty,
					noDate: t.group.noDate,
				})
				: null,
		[viewMode, selectionUuids, items, groupBy, t.group.empty, t.group.noDate],
	)

	const infoUuid = (() => {
		if (viewMode === 'table') return selectedUuid
		if (panelFocus?.kind === 'file') return panelFocus.uuid
		return selectedUuid
	})()

	const setMode = (mode: SidePanelMode) => {
		setSidePanelMode((prev) => {
			if (prev === mode) return prev
			saveSidePanelMode(mode)
			return mode
		})
	}

	const reload = useCallback(async () => {
		setError(null)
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
			const currentSelection = selectedRef.current
			if (currentSelection && !list.some((item) => item.uuid === currentSelection)) {
				setSelectedUuid(null)
				setPanelFocus((prev) => (prev?.kind === 'file' && prev.uuid === currentSelection ? null : prev))
			}
			setSelectedIds((prev) => {
				if (prev.size === 0) return prev
				const next = new Set<string>()
				for (const id of prev) {
					if (list.some((item) => item.uuid === id)) next.add(id)
				}
				return next.size === prev.size ? prev : next
			})
		} catch (cause) {
			setError(String(cause))
		} finally {
			setLoading(false)
		}
	}, [filter])

	useEffect(() => {
		void reload()
	}, [reload])

	useEffect(() => {
		if (!error) return
		const timer = window.setTimeout(() => setError(null), 5000)
		return () => window.clearTimeout(timer)
	}, [error])

	useEffect(() => {
		if (!ingestMessage) return
		const timer = window.setTimeout(() => setIngestMessage(null), 5000)
		return () => window.clearTimeout(timer)
	}, [ingestMessage])

	useEffect(() => {
		const onMove = (event: MouseEvent) => {
			const drag = dragRef.current
			const body = bodyRef.current
			if (!drag || !body) return
			setDetailWidth(clampDetailWidth(drag.startWidth + drag.startX - event.clientX, body.clientWidth))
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

	const switchDb = async () => {
		await closeDatabase()
		onSwitchDb()
	}

	const onSplitterDown = (event: ReactMouseEvent) => {
		event.preventDefault()
		dragRef.current = { startX: event.clientX, startWidth: detailWidth }
		document.body.style.cursor = 'col-resize'
		document.body.style.userSelect = 'none'
	}

	const onImportJsonl = async (): Promise<boolean> => {
		const path = await pickJsonlFile()
		if (!path) return false
		setIngestMessage(null)
		const stats = await ingestJsonlFile(path)
		setIngestMessage(t.main.importStats(
			stats.records_seen,
			stats.afiles_created,
			stats.instances_created,
			stats.instances_skipped,
		))
		await reload()
		return true
	}

	const onVolumesChanged = useCallback(() => {
		setDetailRefreshKey((value) => value + 1)
		void reload()
	}, [reload])

	const onScanCompleted = useCallback(() => {
		void reload()
	}, [reload])

	const onSort = (sortBy: AFileSortBy) => {
		setFilter((previous) => {
			const currentBy = (previous.sort_by ?? 'name') as AFileSortBy
			const currentDirection = (previous.sort_dir ?? 'asc') as AFileSortDir
			return currentBy === sortBy
				? { ...previous, sort_by: sortBy, sort_dir: currentDirection === 'asc' ? 'desc' : 'asc' }
				: { ...previous, sort_by: sortBy, sort_dir: 'asc' }
		})
	}

	const onChangeViewMode = (mode: ViewMode) => {
		setViewMode(mode)
		if (mode === 'table') {
			setSelectedIds(new Set())
			setPanelFocus(selectedUuid ? { kind: 'file', uuid: selectedUuid } : null)
			if (selectedUuid) setMode('info')
		} else {
			if (!groupBy[0]) setGroupBy([DEFAULT_GROUP, null, null])
			setMode('grouping')
			if (selectedUuid) {
				setPanelFocus({ kind: 'file', uuid: selectedUuid })
			}
		}
	}

	const onTableSelect = (uuid: string) => {
		setSelectedUuid((prev) => (prev === uuid ? prev : uuid))
		setPanelFocus((prev) => (prev?.kind === 'file' && prev.uuid === uuid ? prev : { kind: 'file', uuid }))
		setMode('info')
	}

	const onClearTableSelect = () => {
		setSelectedUuid(null)
		setPanelFocus(null)
	}

	const onFocusFile = (uuid: string) => {
		setSelectedUuid((prev) => (prev === uuid ? prev : uuid))
		setPanelFocus((prev) => (prev?.kind === 'file' && prev.uuid === uuid ? prev : { kind: 'file', uuid }))
		setMode('info')
	}

	const onFocusGroup = (id: string, label: string, fileUuids: string[]) => {
		setPanelFocus((prev) =>
			prev?.kind === 'group' && prev.id === id ? prev : { kind: 'group', id, label, fileUuids },
		)
		setMode('selection')
	}

	const onToggleExpanded = (id: string) => {
		setExpandedIds((prev) => {
			const next = new Set(prev)
			if (next.has(id)) next.delete(id)
			else next.add(id)
			return next
		})
	}

	const onToggleSelect = (uuids: string[], selected: boolean) => {
		setSelectedIds((prev) => {
			const next = new Set(prev)
			for (const id of uuids) {
				if (selected) next.add(id)
				else next.delete(id)
			}
			return next
		})
		setPanelFocus(null)
		setMode('selection')
	}

	const onChangeGroupBy = (next: GroupBy) => {
		setGroupBy(next)
		setExpandedIds(new Set())
		if (next[0]) setViewMode('group')
	}

	const onApplyPreset = (next: GroupBy) => {
		setViewMode('group')
		onChangeGroupBy(next[0] ? next : [DEFAULT_GROUP, null, null])
		setMode('grouping')
	}

	const sortBy = (filter.sort_by ?? 'name') as AFileSortBy
	const sortDirection = (filter.sort_dir ?? 'asc') as AFileSortDir
	const dbLabel = dbNameWithoutExtension(db.file_name)

	const infoBody = (
		<DetailPanel
			uuid={infoUuid}
			refreshKey={detailRefreshKey}
			onChanged={() => void reload()}
		/>
	)

	const selectionBody = (
		<SelectionPanel
			uuids={selectionUuids}
			items={items}
			label={selectionLabel}
			onClear={() => {
				setSelectedIds(new Set())
				setPanelFocus(null)
			}}
			onChanged={() => void reload()}
			connectItems={selectionConnectItems}
		/>
	)

	return (
		<Root>
			<TopBar>
				<Toolbar aria-label={t.main.toolbarAria}>
					<Button startIcon={<ArrowBackOutlined />} color="inherit" onClick={() => void switchDb()}>
						{t.main.database}
					</Button>
					<ToolbarSpacer />
					<Button startIcon={<DnsOutlined />} color="inherit" onClick={() => setShowVolumes(true)}>
						{t.main.volumes}
					</Button>
					<Button startIcon={<SearchOutlined />} color="inherit" onClick={() => setShowScan(true)}>
						{t.main.scan}
					</Button>
					<Button startIcon={<SettingsOutlined />} color="inherit" onClick={onOpenSettings}>
						{t.main.settings}
					</Button>
				</Toolbar>
			</TopBar>

			{(error || ingestMessage) && (
				<NoticeArea>
					{error && (
						<Alert severity="error" onClose={() => setError(null)}>
							{error}
						</Alert>
					)}
					{ingestMessage && (
						<Alert severity="success" onClose={() => setIngestMessage(null)}>
							{ingestMessage}
						</Alert>
					)}
				</NoticeArea>
			)}

			<WorkArea>
				{showVolumes && (
					<Overlay>
						<VolumesPanel onClose={() => setShowVolumes(false)} onChanged={onVolumesChanged} />
					</Overlay>
				)}
				<MainToolbar
					filter={filter}
					facets={facets}
					viewMode={viewMode}
					groupBy={groupBy}
					presets={groupPresets}
					onChangeFilter={setFilter}
					onChangeViewMode={onChangeViewMode}
					onApplyPreset={onApplyPreset}
				/>
				<Body
					ref={bodyRef}
					style={{ gridTemplateColumns: `minmax(320px, 1fr) 5px ${detailWidth}px` }}
				>
					<DataColumn>
						<ListPane>
							<ListFill>
								{loading && items.length === 0
									? (
										<Box display="flex" justifyContent="center" padding={6}>
											<CircularProgress size={28} aria-label={t.main.loadingList} />
										</Box>
									)
									: viewMode === 'table'
									? (
										<AFileList
											items={visibleItems}
											selectedUuid={selectedUuid}
											sortBy={sortBy}
											sortDir={sortDirection}
											onSort={onSort}
											onSelect={onTableSelect}
											onClearSelect={onClearTableSelect}
										/>
									)
									: (
										<AFileGroupTree
											items={visibleItems}
											groupBy={groupBy}
											expandedIds={expandedIds}
											selectedIds={selectedIds}
											onToggleExpanded={onToggleExpanded}
											onToggleSelect={onToggleSelect}
											onFocusFile={onFocusFile}
											onFocusGroup={onFocusGroup}
										/>
									)}
							</ListFill>
						</ListPane>
					</DataColumn>
					<Splitter
						role="separator"
						aria-orientation="vertical"
						aria-label={t.main.resizeSplitterAria}
						onMouseDown={onSplitterDown}
					/>
					<PanelWrap>
						<SidePanel
							mode={sidePanelMode}
							filter={filter}
							facets={facets}
							hideRules={hideRules}
							hideEnabled={hideEnabled}
							groupBy={groupBy}
							presets={groupPresets}
							onChangeMode={setMode}
							onChangeFilter={setFilter}
							onChangeHideRules={setHideRules}
							onChangeHideEnabled={setHideEnabled}
							onChangeGroupBy={onChangeGroupBy}
							onChangePresets={setGroupPresets}
							onApplyPreset={onApplyPreset}
							infoBody={infoBody}
							selectionBody={selectionBody}
						/>
					</PanelWrap>
				</Body>
			</WorkArea>

			<MainFooter
				dbName={dbLabel}
				total={totalCount}
				visible={visibleItems.length}
				selected={selectedCount}
				filtersApplied={filtersApplied}
				hiddenCount={hiddenCount}
				hideEnabled={hideEnabled}
				onResetFilters={() => setFilter(resetIncludeFilter(filter))}
				onToggleHide={() => setHideEnabled((v) => !v)}
			/>

			<ScanDialog
				open={showScan}
				onClose={() => setShowScan(false)}
				onCompleted={onScanCompleted}
				onImportJsonl={onImportJsonl}
			/>
		</Root>
	)
}
