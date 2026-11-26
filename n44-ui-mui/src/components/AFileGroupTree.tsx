import ChevronRight from '@mui/icons-material/ChevronRight'
import ExpandMore from '@mui/icons-material/ExpandMore'
import { Box, Checkbox, IconButton, Typography } from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import { useVirtualizer } from '@tanstack/react-virtual'
import { formatBytes, mimeLabel, useI18n } from 'n44-ui-core'
import { type MouseEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
	buildFlatRows,
	type FlatRow,
	type GroupBy,
	type GroupLabels,
} from '../lib/groupTree'
import {
	claimListFocus,
	clampIndex,
	createNavHoldController,
	ensureRowVisible,
	isInteractiveChrome,
	isListActionKey,
	isListNavKey,
	listCursorRing,
	pageStep,
	shouldIgnoreListNav,
} from '../lib/listKeyboard'

const ROW_HEIGHT = 32

const Root = styled(Box)(({ theme }) => ({
	height: '100%',
	minHeight: 0,
	display: 'flex',
	flexDirection: 'column',
	backgroundColor: theme.palette.background.paper,
	outline: 'none',
	'&:focus-visible': {
		boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}`,
	},
}))

const Scroll = styled(Box)({
	flex: 1,
	minHeight: 0,
	overflow: 'auto',
})

const Row = styled(Box, {
	shouldForwardProp: (prop) =>
		prop !== 'checked' && prop !== 'online' && prop !== 'cursor' && prop !== 'marked',
})<{ checked: boolean; online: boolean; cursor: boolean; marked: boolean }>(
	({ theme, checked, online, cursor, marked }) => ({
		display: 'flex',
		alignItems: 'center',
		gap: 4,
		height: ROW_HEIGHT,
		paddingRight: 10,
		boxSizing: 'border-box',
		borderBottom: `1px solid ${theme.palette.divider}`,
		cursor: 'pointer',
		opacity: online ? 1 : 0.55,
		backgroundColor: marked
			? alpha(theme.palette.primary.main, 0.12)
			: checked
			? alpha(theme.palette.primary.main, 0.06)
			: theme.palette.background.paper,
		boxShadow: cursor ? listCursorRing(theme.palette.primary.main) : 'none',
		'&:hover': {
			backgroundColor: marked
				? alpha(theme.palette.primary.main, 0.18)
				: checked
				? alpha(theme.palette.primary.main, 0.1)
				: theme.palette.action.hover,
		},
	}),
)

const Label = styled(Typography)({
	flex: 1,
	minWidth: 0,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
	fontSize: 13,
	fontWeight: 600,
})

const Meta = styled(Typography)(({ theme }) => ({
	flexShrink: 0,
	fontSize: 12,
	color: theme.palette.text.secondary,
	whiteSpace: 'nowrap',
}))

export type PanelFocus =
	| { kind: 'file'; uuid: string }
	| { kind: 'group'; id: string; label: string; fileUuids: string[] }
	| null

type Props = {
	items: import('n44-ui-core').AFileListItem[]
	groupBy: GroupBy
	expandedIds: Set<string>
	selectedIds: Set<string>
	onToggleExpanded: (id: string) => void
	onToggleSelect: (uuids: string[], selected: boolean) => void
	onFocusFile: (uuid: string) => void
	onFocusGroup: (id: string, label: string, fileUuids: string[]) => void
}

function selectionState(uuids: string[], selectedIds: Set<string>): { checked: boolean; indeterminate: boolean } {
	if (uuids.length === 0 || selectedIds.size === 0) return { checked: false, indeterminate: false }
	let n = 0
	for (const id of uuids) {
		if (selectedIds.has(id)) n += 1
	}
	if (n === 0) return { checked: false, indeterminate: false }
	if (n === uuids.length) return { checked: true, indeterminate: false }
	return { checked: false, indeterminate: true }
}

/** Prefer iterating selectedIds (usually small) over huge group file lists. */
function groupSelectionState(
	fileUuidSet: Set<string>,
	selectedIds: Set<string>,
): { checked: boolean; indeterminate: boolean } {
	if (fileUuidSet.size === 0 || selectedIds.size === 0) return { checked: false, indeterminate: false }
	let n = 0
	for (const id of selectedIds) {
		if (fileUuidSet.has(id)) n += 1
	}
	if (n === 0) return { checked: false, indeterminate: false }
	if (n >= fileUuidSet.size) return { checked: true, indeterminate: false }
	return { checked: false, indeterminate: true }
}

function rowUuids(row: FlatRow): string[] {
	return row.kind === 'group' ? row.fileUuids : [row.uuid]
}

function findParentIndex(rows: FlatRow[], index: number): number | null {
	const row = rows[index]
	if (!row || row.depth === 0) return null
	const targetDepth = row.depth - 1
	for (let i = index - 1; i >= 0; i--) {
		const candidate = rows[i]
		if (candidate.kind === 'group' && candidate.depth === targetDepth) return i
	}
	return null
}

function rowIdsInRange(rows: FlatRow[], from: number, to: number): Set<string> {
	const start = Math.min(from, to)
	const end = Math.max(from, to)
	const out = new Set<string>()
	for (let i = start; i <= end; i++) out.add(rows[i].id)
	return out
}

/** Space target: file rows in the mark; if only groups marked, use those groups' fileUuids. */
function uuidsForMarkedSpace(rows: FlatRow[], markedIds: Set<string>): string[] {
	const markedRows = rows.filter((row) => markedIds.has(row.id))
	const files = markedRows.filter((row): row is Extract<FlatRow, { kind: 'file' }> => row.kind === 'file')
	if (files.length > 0) return files.map((row) => row.uuid)
	const out: string[] = []
	const seen = new Set<string>()
	for (const row of markedRows) {
		for (const id of rowUuids(row)) {
			if (seen.has(id)) continue
			seen.add(id)
			out.push(id)
		}
	}
	return out
}

export function AFileGroupTree({
	items,
	groupBy,
	expandedIds,
	selectedIds,
	onToggleExpanded,
	onToggleSelect,
	onFocusFile,
	onFocusGroup,
}: Props) {
	const { t } = useI18n()
	const rootRef = useRef<HTMLDivElement>(null)
	const parentRef = useRef<HTMLDivElement>(null)
	const [cursorId, setCursorId] = useState<string | null>(null)
	/** Multi-row highlight for Space → checkboxes. Not updated on plain ↑/↓. */
	const [markedIds, setMarkedIds] = useState<Set<string>>(() => new Set())
	const anchorIndexRef = useRef(0)
	const cursorIdRef = useRef<string | null>(null)
	const cursorIndexRef = useRef(0)
	const markedIdsRef = useRef(markedIds)
	const rowsRef = useRef<FlatRow[]>([])
	const selectedIdsRef = useRef(selectedIds)
	const itemsRef = useRef(items)

	cursorIdRef.current = cursorId
	markedIdsRef.current = markedIds
	selectedIdsRef.current = selectedIds
	itemsRef.current = items

	const labels: GroupLabels = useMemo(
		() => ({
			empty: t.group.empty,
			noDate: t.group.noDate,
		}),
		[t],
	)

	const rows = useMemo(
		() => buildFlatRows(items, groupBy, expandedIds, labels),
		[items, groupBy, expandedIds, labels],
	)
	rowsRef.current = rows

	const onToggleExpandedRef = useRef(onToggleExpanded)
	const onToggleSelectRef = useRef(onToggleSelect)
	const onFocusFileRef = useRef(onFocusFile)
	const onFocusGroupRef = useRef(onFocusGroup)
	onToggleExpandedRef.current = onToggleExpanded
	onToggleSelectRef.current = onToggleSelect
	onFocusFileRef.current = onFocusFile
	onFocusGroupRef.current = onFocusGroup

	/** Activate panel for cursor row (Enter / click only — not while arrowing). */
	const activateCursorRow = () => {
		const flat = rowsRef.current
		const row = flat[cursorIndexRef.current]
		if (!row) return
		if (row.kind === 'file') onFocusFileRef.current(row.uuid)
		else onFocusGroupRef.current(row.id, row.label, row.fileUuids)
	}

	/** Plain nav: cursor + scroll only. */
	const moveCursorOnly = (index: number) => {
		const flat = rowsRef.current
		const row = flat[index]
		if (!row) return
		cursorIndexRef.current = index
		anchorIndexRef.current = index
		cursorIdRef.current = row.id
		setCursorId(row.id)
		setMarkedIds((prev) => (prev.size === 0 ? prev : new Set()))
		ensureRowVisible(parentRef.current, index, ROW_HEIGHT)
	}

	/** Shift-range: cursor + highlight. */
	const markRange = (index: number) => {
		const flat = rowsRef.current
		const next = clampIndex(index, flat.length)
		if (next < 0) return
		const row = flat[next]
		cursorIndexRef.current = next
		cursorIdRef.current = row.id
		setCursorId(row.id)
		setMarkedIds(rowIdsInRange(flat, anchorIndexRef.current, next))
		ensureRowVisible(parentRef.current, next, ROW_HEIGHT)
	}

	/** Explicit mark one row (Enter / Esc / click helpers). */
	const markSingle = (index: number) => {
		const flat = rowsRef.current
		const row = flat[index]
		if (!row) return
		cursorIndexRef.current = index
		anchorIndexRef.current = index
		cursorIdRef.current = row.id
		setCursorId(row.id)
		setMarkedIds((prev) => {
			if (prev.size === 1 && prev.has(row.id)) return prev
			return new Set([row.id])
		})
		ensureRowVisible(parentRef.current, index, ROW_HEIGHT)
	}

	const runNavStep = (key: string, shiftKey: boolean) => {
		const flat = rowsRef.current
		if (flat.length === 0) return
		let current = cursorIndexRef.current
		if (current < 0 || current >= flat.length) current = 0
		const row = flat[current]
		const step = pageStep(parentRef.current?.clientHeight ?? 320, ROW_HEIGHT)

		switch (key) {
			case 'ArrowDown': {
				const next = clampIndex(current + 1, flat.length)
				if (next < 0) return
				if (shiftKey) markRange(next)
				else moveCursorOnly(next)
				return
			}
			case 'ArrowUp': {
				const next = clampIndex(current - 1, flat.length)
				if (next < 0) return
				if (shiftKey) markRange(next)
				else moveCursorOnly(next)
				return
			}
			case 'Home':
				if (shiftKey) markRange(0)
				else moveCursorOnly(0)
				return
			case 'End':
				if (shiftKey) markRange(flat.length - 1)
				else moveCursorOnly(flat.length - 1)
				return
			case 'PageDown': {
				const next = clampIndex(current + step, flat.length)
				if (shiftKey) markRange(next)
				else moveCursorOnly(next)
				return
			}
			case 'PageUp': {
				const next = clampIndex(current - step, flat.length)
				if (shiftKey) markRange(next)
				else moveCursorOnly(next)
				return
			}
			case 'ArrowRight':
				if (row?.kind === 'group' && !row.expanded) onToggleExpandedRef.current(row.id)
				return
			case 'ArrowLeft':
				if (row?.kind === 'group' && row.expanded) {
					onToggleExpandedRef.current(row.id)
					return
				}
				{
					const parent = findParentIndex(flat, current)
					if (parent != null) moveCursorOnly(parent)
				}
				return
			default:
				return
		}
	}

	// Only when the flat tree changes — not on every cursor move.
	useEffect(() => {
		if (rows.length === 0) {
			setCursorId(null)
			cursorIndexRef.current = 0
			setMarkedIds(new Set())
			return
		}
		const valid = new Set(rows.map((row) => row.id))
		const prevCursor = cursorIdRef.current
		if (!prevCursor || !valid.has(prevCursor)) {
			const row = rows[0]
			cursorIndexRef.current = 0
			anchorIndexRef.current = 0
			cursorIdRef.current = row.id
			setCursorId(row.id)
			setMarkedIds(new Set())
			return
		}
		const idx = rows.findIndex((row) => row.id === prevCursor)
		if (idx >= 0) cursorIndexRef.current = idx
		setMarkedIds((prev) => {
			const next = new Set<string>()
			for (const id of prev) {
				if (valid.has(id)) next.add(id)
			}
			if (next.size === prev.size) {
				let same = true
				for (const id of next) {
					if (!prev.has(id)) {
						same = false
						break
					}
				}
				if (same) return prev
			}
			return next
		})
	}, [rows])

	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_HEIGHT,
		overscan: 12,
	})

	useEffect(() => {
		const hold = createNavHoldController()
		const shiftRef = { current: false }

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Shift') shiftRef.current = true
			if (shouldIgnoreListNav(event.target)) return
			const flat = rowsRef.current
			if (flat.length === 0) return

			const listFocused = Boolean(rootRef.current?.contains(document.activeElement))
			const nav = isListNavKey(event.key)
			const action = isListActionKey(event)
			if (!nav && !action) return
			if (action && event.key !== 'Escape' && !listFocused && isInteractiveChrome(event.target)) {
				return
			}

			const meta = event.metaKey || event.ctrlKey
			if (meta && (event.key === 'a' || event.key === 'A')) {
				event.preventDefault()
				hold.stopAll()
				claimListFocus(rootRef.current)
				onToggleSelectRef.current(itemsRef.current.map((item) => item.uuid), true)
				return
			}

			if (nav) {
				event.preventDefault()
				if (event.repeat) return
				claimListFocus(rootRef.current)
				shiftRef.current = event.shiftKey
				const key = event.key
				hold.start(key, () => runNavStep(key, shiftRef.current))
				return
			}

			const current = clampIndex(cursorIndexRef.current, flat.length)

			switch (event.key) {
				case ' ': {
					event.preventDefault()
					hold.stopAll()
					claimListFocus(rootRef.current)
					const marks = markedIdsRef.current
					const row = flat[current]
					const effective = marks.size > 0 ? marks : row ? new Set([row.id]) : new Set<string>()
					const uuids = uuidsForMarkedSpace(flat, effective)
					if (uuids.length === 0) break
					const state = selectionState(uuids, selectedIdsRef.current)
					onToggleSelectRef.current(uuids, !state.checked)
					break
				}
				case 'Enter': {
					event.preventDefault()
					hold.stopAll()
					claimListFocus(rootRef.current)
					markSingle(current)
					activateCursorRow()
					break
				}
				case 'Escape': {
					event.preventDefault()
					hold.stopAll()
					setMarkedIds(new Set())
					break
				}
				default:
					break
			}
		}

		const onKeyUp = (event: KeyboardEvent) => {
			if (event.key === 'Shift') shiftRef.current = false
			if (!isListNavKey(event.key)) return
			hold.stop(event.key)
		}

		const onBlur = () => hold.stopAll()

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('keyup', onKeyUp)
		window.addEventListener('blur', onBlur)
		return () => {
			hold.stopAll()
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('keyup', onKeyUp)
			window.removeEventListener('blur', onBlur)
		}
	}, [])

	const onCheckbox = (event: MouseEvent, row: FlatRow, index: number) => {
		event.stopPropagation()
		const uuids = rowUuids(row)
		const state = selectionState(uuids, selectedIds)
		onToggleSelect(uuids, !state.checked)
		cursorIndexRef.current = index
		anchorIndexRef.current = index
		cursorIdRef.current = row.id
		setCursorId(row.id)
		setMarkedIds(new Set())
		rootRef.current?.focus()
	}

	return (
		<Root
			ref={rootRef}
			tabIndex={0}
			role="tree"
			onMouseDown={() => rootRef.current?.focus()}
		>
			<Scroll ref={parentRef}>
				<Box position="relative" width="100%" height={virtualizer.getTotalSize()}>
					{virtualizer.getVirtualItems().map((virtualRow) => {
						const row = rows[virtualRow.index]
						const padLeft = 4 + row.depth * 16
						const isCursor = row.id === cursorId
						const isMarked = markedIds.has(row.id)
						if (row.kind === 'group') {
							const state = groupSelectionState(row.fileUuidSet, selectedIds)
							return (
								<Row
									key={row.id}
									checked={state.checked}
									online
									cursor={isCursor}
									marked={isMarked}
									onClick={() => {
										cursorIndexRef.current = virtualRow.index
										anchorIndexRef.current = virtualRow.index
										cursorIdRef.current = row.id
										setCursorId(row.id)
										setMarkedIds(new Set())
										onFocusGroup(row.id, row.label, row.fileUuids)
									}}
									style={{
										position: 'absolute',
										top: 0,
										left: 0,
										width: '100%',
										transform: `translateY(${virtualRow.start}px)`,
										paddingLeft: padLeft,
									}}
								>
									<IconButton
										size="small"
										tabIndex={-1}
										aria-label={row.expanded ? 'collapse' : 'expand'}
										onClick={(e) => {
											e.stopPropagation()
											onToggleExpanded(row.id)
											cursorIndexRef.current = virtualRow.index
											anchorIndexRef.current = virtualRow.index
											cursorIdRef.current = row.id
											setCursorId(row.id)
											rootRef.current?.focus()
										}}
										sx={{ p: 0.25 }}
									>
										{row.expanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
									</IconButton>
									<Checkbox
										size="small"
										checked={state.checked}
										indeterminate={state.indeterminate}
										inputProps={{ tabIndex: -1 }}
										onClick={(e) => onCheckbox(e, row, virtualRow.index)}
										sx={{ p: 0.25 }}
									/>
									<Label>{row.label}</Label>
									<Meta>{t.group.fileCount(row.fileCount)}</Meta>
								</Row>
							)
						}

						const checked = selectedIds.has(row.uuid)
						return (
							<Row
								key={row.id}
								checked={checked}
								online={row.item.is_online}
								cursor={isCursor}
								marked={isMarked}
								onClick={() => {
									cursorIndexRef.current = virtualRow.index
									anchorIndexRef.current = virtualRow.index
									cursorIdRef.current = row.id
									setCursorId(row.id)
									setMarkedIds(new Set())
									onFocusFile(row.uuid)
								}}
								style={{
									position: 'absolute',
									top: 0,
									left: 0,
									width: '100%',
									transform: `translateY(${virtualRow.start}px)`,
									paddingLeft: padLeft + 28,
								}}
							>
								<Checkbox
									size="small"
									checked={checked}
									inputProps={{ tabIndex: -1 }}
									onClick={(e) => onCheckbox(e, row, virtualRow.index)}
									sx={{ p: 0.25 }}
								/>
								<Label title={row.item.name}>{row.item.name}</Label>
								<Meta title={row.item.mime_type ?? undefined}>{mimeLabel(row.item.mime_type)}</Meta>
								<Meta>{formatBytes(row.item.logical_size)}</Meta>
							</Row>
						)
					})}
				</Box>
			</Scroll>
		</Root>
	)
}
