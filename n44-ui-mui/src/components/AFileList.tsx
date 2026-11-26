import { Box, ButtonBase, Chip, Tooltip, Typography } from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import { useVirtualizer } from '@tanstack/react-virtual'
import { type AFileListItem, type AFileSortBy, type AFileSortDir, formatBytes, formatMonthYear, formatUnix, mimeLabel, useI18n } from 'n44-ui-core'
import { useEffect, useRef, useState } from 'react'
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
const HEADER_HEIGHT = 28
const COLUMNS = 'minmax(0, 1fr) 92px 68px 74px 74px 88px'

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

const GridRow = styled(Box)({
	display: 'grid',
	gridTemplateColumns: COLUMNS,
	alignItems: 'center',
	gap: 8,
	padding: '0 10px',
	boxSizing: 'border-box',
})

const Header = styled(GridRow)(({ theme }) => ({
	height: HEADER_HEIGHT,
	flexShrink: 0,
	borderBottom: `1px solid ${theme.palette.divider}`,
	backgroundColor: theme.palette.action.hover,
}))

const HeaderButton = styled(ButtonBase, {
	shouldForwardProp: (prop) => prop !== 'active',
})<{ active: boolean }>(({ theme, active }) => ({
	justifyContent: 'flex-start',
	minWidth: 0,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
	fontSize: 12,
	fontWeight: 600,
	color: active ? theme.palette.primary.main : theme.palette.text.secondary,
}))

const Scroll = styled(Box)({
	flex: 1,
	minHeight: 0,
	overflow: 'auto',
})

const VirtualRow = styled(GridRow, {
	shouldForwardProp: (prop) => prop !== 'selected' && prop !== 'online' && prop !== 'cursor',
})<{ selected: boolean; online: boolean; cursor: boolean }>(({ theme, selected, online, cursor }) => ({
	height: ROW_HEIGHT,
	borderBottom: `1px solid ${theme.palette.divider}`,
	cursor: 'pointer',
	opacity: online ? 1 : 0.55,
	backgroundColor: selected ? alpha(theme.palette.primary.main, 0.12) : theme.palette.background.paper,
	boxShadow: cursor ? listCursorRing(theme.palette.primary.main) : 'none',
	'&:hover': {
		backgroundColor: selected ? alpha(theme.palette.primary.main, 0.16) : theme.palette.action.hover,
	},
}))

const Name = styled(Typography)({
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
	fontWeight: 600,
})

const Meta = styled(Typography)(({ theme }) => ({
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
	fontSize: 13,
	color: theme.palette.text.secondary,
}))

const DateText = styled(Meta)({
	fontVariantNumeric: 'tabular-nums',
	fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
	overflow: 'visible',
})

const InstanceCounts = styled(Box)({
	display: 'flex',
	alignItems: 'center',
	gap: 3,
	fontSize: 12,
	whiteSpace: 'nowrap',
})

type Props = {
	items: AFileListItem[]
	selectedUuid: string | null
	sortBy: AFileSortBy
	sortDir: AFileSortDir
	onSort: (by: AFileSortBy) => void
	onSelect: (uuid: string) => void
	onClearSelect: () => void
}

export function AFileList({ items, selectedUuid, sortBy, sortDir, onSort, onSelect, onClearSelect }: Props) {
	const { t } = useI18n()
	const rootRef = useRef<HTMLDivElement>(null)
	const parentRef = useRef<HTMLDivElement>(null)
	const [cursorIndex, setCursorIndex] = useState(0)
	const cursorIndexRef = useRef(0)
	const itemsRef = useRef(items)
	itemsRef.current = items
	cursorIndexRef.current = cursorIndex

	const onSelectRef = useRef(onSelect)
	const onClearSelectRef = useRef(onClearSelect)
	onSelectRef.current = onSelect
	onClearSelectRef.current = onClearSelect

	const virtualizer = useVirtualizer({
		count: items.length,
		getScrollElement: () => parentRef.current,
		estimateSize: () => ROW_HEIGHT,
		overscan: 12,
	})

	useEffect(() => {
		if (items.length === 0) {
			setCursorIndex(0)
			cursorIndexRef.current = 0
			return
		}
		setCursorIndex((prev) => {
			const next = clampIndex(prev, items.length)
			cursorIndexRef.current = next
			return next
		})
	}, [items])

	const moveCursor = (nextIndex: number) => {
		const list = itemsRef.current
		const index = clampIndex(nextIndex, list.length)
		if (index < 0) return
		cursorIndexRef.current = index
		setCursorIndex(index)
		ensureRowVisible(parentRef.current, index, ROW_HEIGHT)
	}

	useEffect(() => {
		const hold = createNavHoldController()

		const runNavStep = (key: string) => {
			const list = itemsRef.current
			if (list.length === 0) return
			const current = clampIndex(cursorIndexRef.current, list.length)
			const step = pageStep(parentRef.current?.clientHeight ?? 320, ROW_HEIGHT)
			switch (key) {
				case 'ArrowDown':
					moveCursor(current < 0 ? 0 : current + 1)
					break
				case 'ArrowUp':
					moveCursor(current < 0 ? list.length - 1 : current - 1)
					break
				case 'Home':
					moveCursor(0)
					break
				case 'End':
					moveCursor(list.length - 1)
					break
				case 'PageDown':
					moveCursor(current < 0 ? 0 : current + step)
					break
				case 'PageUp':
					moveCursor(current < 0 ? list.length - 1 : current - step)
					break
				default:
					break
			}
		}

		const onKeyDown = (event: KeyboardEvent) => {
			if (shouldIgnoreListNav(event.target)) return
			const list = itemsRef.current
			if (list.length === 0) return

			const listFocused = Boolean(rootRef.current?.contains(document.activeElement))
			const nav = isListNavKey(event.key)
			const action = isListActionKey(event)
			if (!nav && !action) return
			if (action && event.key !== 'Escape' && !listFocused && isInteractiveChrome(event.target)) {
				return
			}
			if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return

			if (nav) {
				event.preventDefault()
				if (event.repeat) return
				claimListFocus(rootRef.current)
				const key = event.key
				hold.start(key, () => runNavStep(key))
				return
			}

			const current = clampIndex(cursorIndexRef.current, list.length)
			switch (event.key) {
				case 'Enter':
					event.preventDefault()
					hold.stopAll()
					claimListFocus(rootRef.current)
					if (current >= 0) onSelectRef.current(list[current].uuid)
					else {
						moveCursor(0)
						if (list[0]) onSelectRef.current(list[0].uuid)
					}
					break
				case 'Escape':
					event.preventDefault()
					hold.stopAll()
					onClearSelectRef.current()
					break
				default:
					break
			}
		}

		const onKeyUp = (event: KeyboardEvent) => {
			if (!isListNavKey(event.key)) return
			if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return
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

	const header = (column: AFileSortBy, label: string) => (
		<HeaderButton active={sortBy === column} onClick={() => onSort(column)}>
			{label}
			{sortBy === column ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
		</HeaderButton>
	)

	const safeCursor = items.length === 0 ? -1 : clampIndex(cursorIndex, items.length)

	return (
		<Root
			ref={rootRef}
			tabIndex={0}
			role="listbox"
			aria-label={t.list.colName}
			onMouseDown={() => rootRef.current?.focus()}
		>
			<Header>
				{header('name', t.list.colName)}
				{header('mime', t.list.colMime)}
				{header('size', t.list.colSize)}
				{header('created', t.list.colCreated)}
				{header('modified', t.list.colModified)}
				{header('instances', t.list.colInstances)}
			</Header>
			<Scroll ref={parentRef}>
				<Box position="relative" width="100%" height={virtualizer.getTotalSize()}>
					{virtualizer.getVirtualItems().map((virtualRow) => {
						const item = items[virtualRow.index]
						return (
							<VirtualRow
								key={item.uuid}
								role="option"
								aria-selected={selectedUuid === item.uuid}
								selected={selectedUuid === item.uuid}
								online={item.is_online}
								cursor={safeCursor === virtualRow.index}
								onClick={() => {
									cursorIndexRef.current = virtualRow.index
									setCursorIndex(virtualRow.index)
									rootRef.current?.focus()
									onSelect(item.uuid)
								}}
								style={{
									position: 'absolute',
									top: 0,
									left: 0,
									width: '100%',
									transform: `translateY(${virtualRow.start}px)`,
								}}
							>
								<Name>{item.name}</Name>
								<Meta title={item.mime_type ?? undefined}>{mimeLabel(item.mime_type)}</Meta>
								<Meta>{formatBytes(item.logical_size)}</Meta>
								<Tooltip title={formatUnix(item.created_at)}>
									<DateText>{formatMonthYear(item.created_at)}</DateText>
								</Tooltip>
								<Tooltip title={formatUnix(item.modified_at)}>
									<DateText>{formatMonthYear(item.modified_at)}</DateText>
								</Tooltip>
								<Tooltip title={t.list.instancesTooltip}>
									<InstanceCounts>
										<span>{item.instance_count} · {item.online_instance_count} ·</span>
										<Chip
											size="small"
											color="primary"
											label={item.controlled_instance_count}
											sx={{ height: 18, fontWeight: 700, '& .MuiChip-label': { px: 0.6 } }}
										/>
									</InstanceCounts>
								</Tooltip>
							</VirtualRow>
						)
					})}
				</Box>
			</Scroll>
		</Root>
	)
}
