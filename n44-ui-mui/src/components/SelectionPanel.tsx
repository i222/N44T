import AddOutlined from '@mui/icons-material/AddOutlined'
import CheckOutlined from '@mui/icons-material/CheckOutlined'
import ClearOutlined from '@mui/icons-material/ClearOutlined'
import EditOutlined from '@mui/icons-material/EditOutlined'
import LabelOffOutlined from '@mui/icons-material/LabelOffOutlined'
import PlaylistAddOutlined from '@mui/icons-material/PlaylistAddOutlined'
import UndoOutlined from '@mui/icons-material/UndoOutlined'
import {
	Autocomplete,
	Alert,
	Box,
	Button,
	Checkbox,
	CircularProgress,
	IconButton,
	Tab,
	Tabs,
	TextField,
	Tooltip,
	Typography,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import {
	type AFileDetail,
	type AFileListItem,
	connectAfilesToStorage,
	type ConnectAFileInput,
	type ControlledStorageDto,
	disconnectAfilesFromStorage,
	formatUnix,
	getAfile,
	listControlledStorages,
	updateAfileDescription,
	updateAfileName,
	updateAfileTags,
	updateAfileUserDtField,
	updateAfileUserField,
	useI18n,
} from 'n44-ui-core'
import { useEffect, useMemo, useRef, useState } from 'react'
import { loadKnownDatetimeKeys } from '../lib/knownDatetimeKeys'
import { loadKnownInfoKeys } from '../lib/knownInfoKeys'
import { loadKnownTags } from '../lib/knownTags'
import { ConfirmDialog } from './ConfirmDialog'
import { EmptyTabPlaceholder } from './EmptyTabPlaceholder'

const Root = styled(Box)(({ theme }) => ({
	height: '100%',
	minHeight: 0,
	overflow: 'auto',
	padding: theme.spacing(1.25, 1.5),
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.25),
	backgroundColor: theme.palette.background.paper,
	boxSizing: 'border-box',
}))

const CompactTabs = styled(Tabs)(({ theme }) => ({
	minHeight: 32,
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
	'& .MuiTab-root': {
		minHeight: 32,
		padding: '0 10px',
		textTransform: 'none',
		fontSize: 12,
	},
}))

const TabBody = styled(Box)({
	flex: 1,
	minHeight: 0,
	display: 'flex',
	flexDirection: 'column',
	gap: 10,
})

const Table = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(0.75),
	fontSize: 13,
	padding: theme.spacing(0.75),
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
}))

const Row = styled(Box)(({ theme }) => ({
	display: 'grid',
	gridTemplateColumns: '1fr auto auto',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	minHeight: 28,
	padding: theme.spacing(0.25, 0.5),
	borderRadius: theme.shape.borderRadius,
}))

const VarRow = styled(Box)(({ theme }) => ({
	display: 'grid',
	gridTemplateColumns: 'auto minmax(0, 1fr) auto',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	minHeight: 32,
	padding: theme.spacing(0.25, 0.5),
	borderRadius: theme.shape.borderRadius,
}))

const VarKey = styled('span')(({ theme }) => ({
	color: theme.palette.text.secondary,
	whiteSpace: 'nowrap',
	fontSize: 13,
}))

const VarValue = styled('span')({
	fontWeight: 600,
	minWidth: 0,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
	display: 'block',
})

const VarValueMuted = styled(VarValue)(({ theme }) => ({
	fontWeight: 500,
	fontStyle: 'italic',
	color: theme.palette.text.secondary,
}))

const Actions = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	alignItems: 'center',
	gap: theme.spacing(0.25),
}))

const StateChip = styled('span')(({ theme }) => ({
	fontSize: 11,
	color: theme.palette.text.secondary,
	whiteSpace: 'nowrap',
}))

const AddBar = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.5),
	minWidth: 0,
	padding: theme.spacing(0.75),
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
}))

const SectionHead = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: theme.spacing(1),
	minHeight: 28,
}))

const SectionLabel = styled(Typography)(({ theme }) => ({
	fontSize: 11,
	fontWeight: 700,
	letterSpacing: '0.06em',
	textTransform: 'uppercase',
	color: theme.palette.text.secondary,
}))

const EditorField = styled(TextField)({
	'& .MuiInputBase-root': {
		minHeight: 28,
		height: 28,
		fontSize: 12,
	},
	'& .MuiInputBase-input': {
		paddingTop: 4,
		paddingBottom: 4,
	},
})

const autocompletePaperSx = {
	border: '1px solid',
	borderColor: 'divider',
	boxShadow: 2,
} as const

/** Key suggestions dropdown: wider than the narrow key input. */
const keySuggestSlotProps = {
	paper: {
		sx: {
			...autocompletePaperSx,
			minWidth: 280,
		},
	},
	popper: {
		sx: {
			minWidth: 280,
			width: 'auto !important',
		},
	},
} as const

const MIXED_TOOLTIP_LIMIT = 10

type InnerTab = 'tags' | 'vars' | 'actions'
type AddKind = 'string' | 'dt'
type VarKind = 'name' | 'description' | 'string' | 'dt'

type TagAgg = {
	tag: string
	count: number
	baseline: 'all' | 'partial'
	current: 'all' | 'partial' | 'none'
}

type VarAgg = {
	id: string
	kind: VarKind
	key: string
	state: 'all' | 'mixed' | 'missing'
	/** Canonical value when state === 'all'; unix seconds as decimal string for dt. */
	value: string | null
	/** Unique present values (canonical) for mixed tooltip. */
	samples: string[]
	baselineValue: string | null
	baselineState: 'all' | 'mixed' | 'missing'
}

type BaselineVar = { state: VarAgg['state']; value: string | null }

type PendingApply = {
	id: string
	kind: VarKind
	key: string
	value: string | null
}

type Props = {
	uuids: string[]
	items: AFileListItem[]
	label?: string | null
	onClear?: () => void
	onChanged: () => void
	connectItems?: ConnectAFileInput[] | null
}

function selectionKey(uuids: string[]): string {
	return [...uuids].sort().join(',')
}

function aggregateTags(
	uuids: string[],
	itemsByUuid: Map<string, AFileListItem>,
	baselineTags: Map<string, 'all' | 'partial'>,
	knownTags: string[],
): TagAgg[] {
	const total = uuids.length
	const counts = new Map<string, number>()
	for (const uuid of uuids) {
		const tags = itemsByUuid.get(uuid)?.tags ?? []
		for (const tag of tags) {
			counts.set(tag, (counts.get(tag) ?? 0) + 1)
		}
	}
	const tagSet = new Set([...knownTags, ...counts.keys(), ...baselineTags.keys()])
	const out: TagAgg[] = []
	for (const tag of tagSet) {
		const count = counts.get(tag) ?? 0
		const current: TagAgg['current'] = count === 0 ? 'none' : count === total ? 'all' : 'partial'
		const baseline = baselineTags.get(tag) ?? (count === total ? 'all' : 'partial')
		out.push({ tag, count, baseline, current })
	}
	out.sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' }))
	return out
}

function uniqueSamples(values: Array<string | null>): string[] {
	const seen = new Set<string>()
	const out: string[] = []
	for (const v of values) {
		if (v == null || seen.has(v)) continue
		seen.add(v)
		out.push(v)
	}
	return out
}

function aggState(values: Array<string | null>): {
	state: VarAgg['state']
	value: string | null
	samples: string[]
} {
	const total = values.length
	const samples = uniqueSamples(values)
	const present = values.filter((v): v is string => v != null)
	if (present.length === 0) return { state: 'missing', value: null, samples }
	if (present.length < total) return { state: 'mixed', value: null, samples }
	const first = present[0]
	const allSame = present.every((v) => v === first)
	return allSame
		? { state: 'all', value: first, samples }
		: { state: 'mixed', value: null, samples }
}

function userFieldValue(detail: AFileDetail, key: string): string | null {
	return detail.user_fields.find((entry) => entry.key === key)?.value ?? null
}

function userDtValue(detail: AFileDetail, key: string): number | null {
	return detail.user_dt_fields.find((entry) => entry.key === key)?.value ?? null
}

function pushAgg(
	out: VarAgg[],
	id: string,
	kind: VarKind,
	key: string,
	values: Array<string | null>,
	baseline: Map<string, BaselineVar>,
): void {
	const { state, value, samples } = aggState(values)
	const base = baseline.get(id)
	out.push({
		id,
		kind,
		key,
		state,
		value,
		samples,
		baselineValue: base?.value ?? value,
		baselineState: base?.state ?? state,
	})
}

function aggregateRootVars(
	details: AFileDetail[],
	baseline: Map<string, BaselineVar>,
	nameLabel: string,
	descLabel: string,
): VarAgg[] {
	if (details.length === 0) {
		return [
			{
				id: 'name',
				kind: 'name',
				key: nameLabel,
				state: 'missing',
				value: null,
				samples: [],
				baselineValue: baseline.get('name')?.value ?? null,
				baselineState: baseline.get('name')?.state ?? 'missing',
			},
			{
				id: 'description',
				kind: 'description',
				key: descLabel,
				state: 'missing',
				value: null,
				samples: [],
				baselineValue: baseline.get('description')?.value ?? null,
				baselineState: baseline.get('description')?.state ?? 'missing',
			},
		]
	}
	const out: VarAgg[] = []
	pushAgg(
		out,
		'name',
		'name',
		nameLabel,
		details.map((d) => {
			const trimmed = d.name.trim()
			return trimmed.length > 0 ? trimmed : null
		}),
		baseline,
	)
	pushAgg(
		out,
		'description',
		'description',
		descLabel,
		details.map((d) => d.description),
		baseline,
	)
	return out
}

function aggregateStringVars(
	details: AFileDetail[],
	baseline: Map<string, BaselineVar>,
): VarAgg[] {
	if (details.length === 0) return []
	const keys = new Set<string>()
	for (const d of details) {
		for (const entry of d.user_fields) keys.add(entry.key)
	}
	for (const id of baseline.keys()) {
		if (id.startsWith('s:')) keys.add(id.slice(2))
	}
	const out: VarAgg[] = []
	for (const key of keys) {
		pushAgg(out, `s:${key}`, 'string', key, details.map((d) => userFieldValue(d, key)), baseline)
	}
	out.sort((a, b) => a.key.localeCompare(b.key, undefined, { sensitivity: 'base' }))
	return out
}

function aggregateDtVars(
	details: AFileDetail[],
	baseline: Map<string, BaselineVar>,
): VarAgg[] {
	if (details.length === 0) return []
	const keys = new Set<string>()
	for (const d of details) {
		for (const entry of d.user_dt_fields) keys.add(entry.key)
	}
	for (const id of baseline.keys()) {
		if (id.startsWith('d:')) keys.add(id.slice(2))
	}
	const out: VarAgg[] = []
	for (const key of keys) {
		const values = details.map((d) => {
			const v = userDtValue(d, key)
			return v == null ? null : String(v)
		})
		pushAgg(out, `d:${key}`, 'dt', key, values, baseline)
	}
	out.sort((a, b) => a.key.localeCompare(b.key, undefined, { sensitivity: 'base' }))
	return out
}

function fromDatetimeLocalValue(value: string): number | null {
	if (!value.trim()) return null
	const ms = new Date(value).getTime()
	if (Number.isNaN(ms)) return null
	return Math.floor(ms / 1000)
}

function toDatetimeLocalValue(sec: number): string {
	const d = new Date(sec * 1000)
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function snapshotBaseline(aggs: VarAgg[]): Map<string, BaselineVar> {
	const map = new Map<string, BaselineVar>()
	for (const agg of aggs) {
		map.set(agg.id, { state: agg.state, value: agg.value })
	}
	return map
}

export function SelectionPanel({ uuids, items, label, onClear, onChanged, connectItems = null }: Props) {
	const { t } = useI18n()
	const [tab, setTab] = useState<InnerTab>('tags')
	const [details, setDetails] = useState<AFileDetail[]>([])
	const [loading, setLoading] = useState(false)
	const [busy, setBusy] = useState(false)
	const [editVarId, setEditVarId] = useState<string | null>(null)
	const [editVarVal, setEditVarVal] = useState('')
	const [addingTag, setAddingTag] = useState(false)
	const [newTag, setNewTag] = useState('')
	const [addingKind, setAddingKind] = useState<AddKind | null>(null)
	const [newVarKey, setNewVarKey] = useState('')
	const [newVarVal, setNewVarVal] = useState('')
	const [knownInfoKeys, setKnownInfoKeys] = useState<string[]>(() => loadKnownInfoKeys())
	const [knownDatetimeKeys, setKnownDatetimeKeys] = useState<string[]>(() => loadKnownDatetimeKeys())
	const [suggestedTags, setSuggestedTags] = useState<string[]>(() => loadKnownTags())
	const [pendingMixed, setPendingMixed] = useState<PendingApply | null>(null)
	const [storages, setStorages] = useState<ControlledStorageDto[]>([])
	const [storageId, setStorageId] = useState('')
	const [cleanAfter, setCleanAfter] = useState(false)
	const [actionMessage, setActionMessage] = useState<string | null>(null)
	const [actionError, setActionError] = useState<string | null>(null)

	const key = selectionKey(uuids)
	/** Per-uuid tag sets at selection change (for exact revert). */
	const baselineTagSetsRef = useRef<Map<string, string[]>>(new Map())
	const baselineTagStateRef = useRef<Map<string, 'all' | 'partial'>>(new Map())
	const baselineVarsRef = useRef<Map<string, BaselineVar>>(new Map())
	const knownTagsRef = useRef<string[]>([])
	const prevKeyRef = useRef<string>('')

	const itemsByUuid = useMemo(() => {
		const map = new Map<string, AFileListItem>()
		for (const item of items) map.set(item.uuid, item)
		return map
	}, [items])

	useEffect(() => {
		if (key !== prevKeyRef.current) {
			prevKeyRef.current = key
			const total = uuids.length
			const counts = new Map<string, number>()
			const perUuid = new Map<string, string[]>()
			for (const uuid of uuids) {
				const tags = [...(itemsByUuid.get(uuid)?.tags ?? [])]
				perUuid.set(uuid, tags)
				for (const tag of tags) {
					counts.set(tag, (counts.get(tag) ?? 0) + 1)
				}
			}
			const baseline = new Map<string, 'all' | 'partial'>()
			for (const [tag, count] of counts) {
				baseline.set(tag, count === total ? 'all' : 'partial')
			}
			baselineTagSetsRef.current = perUuid
			baselineTagStateRef.current = baseline
			knownTagsRef.current = [...counts.keys()]
			baselineVarsRef.current = new Map()
			setEditVarId(null)
			setAddingTag(false)
			setAddingKind(null)
			setNewTag('')
			setNewVarKey('')
			setNewVarVal('')
			setPendingMixed(null)
			setKnownInfoKeys(loadKnownInfoKeys())
			setKnownDatetimeKeys(loadKnownDatetimeKeys())
			setSuggestedTags(loadKnownTags())
		}
	}, [key, uuids, itemsByUuid])

	useEffect(() => {
		if (uuids.length === 0) {
			setDetails([])
			return
		}
		let cancelled = false
		setLoading(true)
		void Promise.all(uuids.map((uuid) => getAfile(uuid)))
			.then((results) => {
				if (cancelled) return
				const next = results.filter((r): r is AFileDetail => r != null)
				setDetails(next)
				if (baselineVarsRef.current.size === 0 && next.length > 0) {
					const root = aggregateRootVars(
						next,
						new Map(),
						t.selection.rootName,
						t.selection.rootDescription,
					)
					const dt = aggregateDtVars(next, new Map())
					const str = aggregateStringVars(next, new Map())
					baselineVarsRef.current = snapshotBaseline([...root, ...dt, ...str])
				}
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [key, uuids, t.selection.rootName, t.selection.rootDescription])

	useEffect(() => {
		let cancelled = false
		void listControlledStorages()
			.then((next) => {
				if (cancelled) return
				setStorages(next)
				setStorageId((current) => current && next.some((storage) => storage.id === current)
					? current
					: next[0]?.id ?? '')
			})
			.catch((cause) => {
				if (!cancelled) setActionError(`${t.selection.actionFailed}: ${String(cause)}`)
			})
		return () => {
			cancelled = true
		}
	}, [t.selection.actionFailed])

	const tagRows = useMemo(
		() => aggregateTags(uuids, itemsByUuid, baselineTagStateRef.current, knownTagsRef.current),
		[uuids, itemsByUuid, key, items],
	)

	const rootRows = useMemo(
		() =>
			aggregateRootVars(
				details,
				baselineVarsRef.current,
				t.selection.rootName,
				t.selection.rootDescription,
			),
		[details, key, t.selection.rootName, t.selection.rootDescription],
	)

	const dtRows = useMemo(
		() => aggregateDtVars(details, baselineVarsRef.current),
		[details, key],
	)

	const stringRows = useMemo(
		() => aggregateStringVars(details, baselineVarsRef.current),
		[details, key],
	)

	const varKeyOptions = useMemo(() => {
		const fromDetails = new Set<string>()
		for (const d of details) {
			for (const entry of d.user_fields) fromDetails.add(entry.key)
		}
		return [...new Set([...knownInfoKeys, ...fromDetails])]
	}, [knownInfoKeys, details])

	const dtKeyOptions = useMemo(() => {
		const fromDetails = new Set<string>()
		for (const d of details) {
			for (const entry of d.user_dt_fields) fromDetails.add(entry.key)
		}
		return [...new Set([...knownDatetimeKeys, ...fromDetails])]
	}, [knownDatetimeKeys, details])

	const tagAddOptions = useMemo(() => {
		const fromSelection = new Set<string>()
		for (const uuid of uuids) {
			for (const tag of itemsByUuid.get(uuid)?.tags ?? []) fromSelection.add(tag)
		}
		return [...new Set([...suggestedTags, ...fromSelection])]
	}, [suggestedTags, uuids, itemsByUuid])

	const applyTags = async (mutator: (tags: string[]) => string[]) => {
		setBusy(true)
		try {
			for (const uuid of uuids) {
				const current = itemsByUuid.get(uuid)?.tags ?? []
				await updateAfileTags(uuid, mutator([...current]))
			}
			onChanged()
		} finally {
			setBusy(false)
		}
	}

	const setTagAll = (tag: string) =>
		void applyTags((tags) => (tags.includes(tag) ? tags : [...tags, tag]))

	const clearTagAll = (tag: string) => {
		if (!knownTagsRef.current.includes(tag)) {
			knownTagsRef.current = [...knownTagsRef.current, tag]
		}
		void applyTags((tags) => tags.filter((t) => t !== tag))
	}

	const revertTag = (tag: string) => {
		void (async () => {
			setBusy(true)
			try {
				for (const uuid of uuids) {
					const baseline = baselineTagSetsRef.current.get(uuid) ?? []
					const had = baseline.includes(tag)
					const current = itemsByUuid.get(uuid)?.tags ?? []
					const next = had
						? (current.includes(tag) ? current : [...current, tag])
						: current.filter((t) => t !== tag)
					await updateAfileTags(uuid, next)
				}
				onChanged()
			} finally {
				setBusy(false)
			}
		})()
	}

	const refreshDetails = async () => {
		const refreshed = await Promise.all(uuids.map((uuid) => getAfile(uuid)))
		setDetails(refreshed.filter((r): r is AFileDetail => r != null))
		onChanged()
	}

	const doApplyVar = async (kind: VarKind, fieldKey: string, value: string | null) => {
		setBusy(true)
		try {
			for (const uuid of uuids) {
				if (kind === 'name') {
					await updateAfileName(uuid, value)
				} else if (kind === 'description') {
					await updateAfileDescription(uuid, value)
				} else if (kind === 'dt') {
					const num = value == null || value === '' ? null : Number(value)
					await updateAfileUserDtField(
						uuid,
						fieldKey,
						num == null || Number.isNaN(num) ? null : num,
					)
				} else {
					await updateAfileUserField(uuid, fieldKey, value)
				}
			}
			await refreshDetails()
		} finally {
			setBusy(false)
			setEditVarId(null)
			setPendingMixed(null)
		}
	}

	const requestApply = (row: VarAgg, value: string | null) => {
		if (row.state === 'mixed') {
			setPendingMixed({ id: row.id, kind: row.kind, key: row.key, value })
			return
		}
		void doApplyVar(row.kind, row.key, value)
	}

	const startEdit = (row: VarAgg) => {
		setEditVarId(row.id)
		if (row.state === 'mixed' || row.state === 'missing' || row.value == null) {
			setEditVarVal('')
			return
		}
		if (row.kind === 'dt') {
			const sec = Number(row.value)
			setEditVarVal(Number.isNaN(sec) ? '' : toDatetimeLocalValue(sec))
			return
		}
		setEditVarVal(row.value)
	}

	const commitEdit = (row: VarAgg) => {
		if (row.kind === 'dt') {
			const num = fromDatetimeLocalValue(editVarVal)
			requestApply(row, num == null ? null : String(num))
			return
		}
		requestApply(row, editVarVal.trim() || null)
	}

	const commitNewTag = () => {
		const tag = newTag.trim()
		if (!tag) return
		if (!knownTagsRef.current.includes(tag)) {
			knownTagsRef.current = [...knownTagsRef.current, tag]
		}
		setAddingTag(false)
		setNewTag('')
		void setTagAll(tag)
	}

	const commitNewVar = () => {
		const keyName = newVarKey.trim()
		if (!keyName || !addingKind) return
		const kind = addingKind
		setAddingKind(null)
		if (kind === 'dt') {
			const num = fromDatetimeLocalValue(newVarVal)
			setNewVarKey('')
			setNewVarVal('')
			void doApplyVar('dt', keyName, num == null ? null : String(num))
			return
		}
		const value = newVarVal.trim() || null
		setNewVarKey('')
		setNewVarVal('')
		void doApplyVar('string', keyName, value)
	}

	const displayValue = (row: VarAgg): string => {
		if (row.state === 'mixed') return t.selection.varStateMixed
		if (row.state === 'missing' || row.value == null) return t.selection.varStateMissing
		if (row.kind === 'dt') {
			const sec = Number(row.value)
			return Number.isNaN(sec) ? row.value : formatUnix(sec)
		}
		return row.value
	}

	const formatSample = (row: VarAgg, sample: string): string => {
		if (row.kind !== 'dt') return sample
		const sec = Number(sample)
		return Number.isNaN(sec) ? sample : formatUnix(sec)
	}

	const connectSelection = async () => {
		if (!storageId || !connectItems?.length) return
		setBusy(true)
		setActionError(null)
		setActionMessage(null)
		try {
			const result = await connectAfilesToStorage({
				storageId,
				items: connectItems,
				syncAfter: true,
			})
			setActionMessage(
				`${t.selection.connectDone(result.created, result.updated, result.skipped)}${
					result.sync_requested ? ` ${t.selection.syncNeeded}` : ''
				}`,
			)
			onChanged()
		} catch (cause) {
			setActionError(`${t.selection.actionFailed}: ${String(cause)}`)
		} finally {
			setBusy(false)
		}
	}

	const disconnectSelection = async () => {
		if (!storageId || uuids.length === 0) return
		setBusy(true)
		setActionError(null)
		setActionMessage(null)
		try {
			const result = await disconnectAfilesFromStorage({
				storageId,
				afileUuids: uuids,
				cleanAfter,
			})
			setActionMessage(t.selection.disconnectDone(result.deleted))
			onChanged()
		} catch (cause) {
			setActionError(`${t.selection.actionFailed}: ${String(cause)}`)
		} finally {
			setBusy(false)
		}
	}

	const mixedTooltip = (row: VarAgg) => {
		const shown = row.samples.slice(0, MIXED_TOOLTIP_LIMIT)
		const hasMore = row.samples.length > MIXED_TOOLTIP_LIMIT
		return (
			<Box
				component="ul"
				sx={{
					m: 0,
					pl: 2,
					py: 0.25,
					maxWidth: 320,
					'& li': { fontSize: 12, lineHeight: 1.45 },
				}}
			>
				{shown.map((sample) => (
					<li key={sample}>{formatSample(row, sample)}</li>
				))}
				{hasMore ? <li>…</li> : null}
			</Box>
		)
	}

	const renderVarRows = (rows: VarAgg[]) => (
		<Table>
			{rows.map((row) => {
				const dirty = row.state !== row.baselineState || row.value !== row.baselineValue
				const shown = displayValue(row)
				const isEditing = editVarId === row.id
				const valueNode = row.state === 'all'
					? <VarValue title={shown}>{shown}</VarValue>
					: (
						<VarValueMuted title={row.state === 'mixed' ? undefined : shown}>
							{shown}
						</VarValueMuted>
					)
				return (
					<VarRow key={row.id}>
						<VarKey>{row.key}:</VarKey>
						{isEditing
							? (
								<EditorField
									size="small"
									fullWidth
									type={row.kind === 'dt' ? 'datetime-local' : 'text'}
									value={editVarVal}
									placeholder={t.selection.varValuePlaceholder}
									onChange={(e) => setEditVarVal(e.target.value)}
									inputProps={row.kind === 'dt' ? { step: 60 } : undefined}
									onKeyDown={(e) => {
										if (e.key === 'Enter') commitEdit(row)
										if (e.key === 'Escape') setEditVarId(null)
									}}
									autoFocus
								/>
							)
							: row.state === 'mixed' && row.samples.length > 0
							? (
								<Tooltip title={mixedTooltip(row)} placement="left" enterDelay={300}>
									<span style={{ minWidth: 0, display: 'block' }}>{valueNode}</span>
								</Tooltip>
							)
							: valueNode}
						<Actions>
							{isEditing
								? (
									<>
										<Tooltip title={t.selection.varSet}>
											<span>
												<IconButton
													size="small"
													disabled={busy
														|| (row.kind === 'dt'
															&& editVarVal.trim() !== ''
															&& fromDatetimeLocalValue(editVarVal) == null)}
													onClick={() => commitEdit(row)}
												>
													<CheckOutlined fontSize="small" />
												</IconButton>
											</span>
										</Tooltip>
										<Tooltip title={t.selection.cancelAdd}>
											<IconButton size="small" onClick={() => setEditVarId(null)}>
												<ClearOutlined fontSize="small" />
											</IconButton>
										</Tooltip>
									</>
								)
								: (
									<>
										<Tooltip title={t.selection.varEdit}>
											<IconButton
												size="small"
												disabled={busy}
												onClick={() => startEdit(row)}
											>
												<EditOutlined fontSize="small" />
											</IconButton>
										</Tooltip>
										<Tooltip title={t.selection.varClear}>
											<span>
												<IconButton
													size="small"
													disabled={busy || row.state === 'missing'}
													onClick={() => requestApply(row, null)}
												>
													<ClearOutlined fontSize="small" />
												</IconButton>
											</span>
										</Tooltip>
										<Tooltip title={t.selection.varRevert}>
											<span>
												<IconButton
													size="small"
													disabled={busy || !dirty || row.baselineState === 'mixed'}
													onClick={() =>
														void doApplyVar(row.kind, row.key, row.baselineValue)}
												>
													<UndoOutlined fontSize="small" />
												</IconButton>
											</span>
										</Tooltip>
									</>
								)}
						</Actions>
					</VarRow>
				)
			})}
		</Table>
	)

	const renderAddBar = (kind: AddKind) => (
		<AddBar>
			<Autocomplete
				freeSolo
				size="small"
				options={kind === 'dt' ? dtKeyOptions : varKeyOptions}
				inputValue={newVarKey}
				openOnFocus
				onInputChange={(_, value) => setNewVarKey(value)}
				onChange={(_, value) => {
					if (typeof value === 'string') setNewVarKey(value)
				}}
				slotProps={keySuggestSlotProps}
				sx={{ flex: '0 1 140px', minWidth: 110 }}
				renderInput={(params) => (
					<EditorField
						{...params}
						autoFocus
						placeholder={t.selection.addVarKeyPlaceholder}
					/>
				)}
			/>
			<EditorField
				size="small"
				type={kind === 'dt' ? 'datetime-local' : 'text'}
				placeholder={t.selection.varValuePlaceholder}
				value={newVarVal}
				onChange={(e) => setNewVarVal(e.target.value)}
				sx={{ flex: 1, minWidth: kind === 'dt' ? 160 : 80 }}
				inputProps={kind === 'dt' ? { step: 60 } : undefined}
				onKeyDown={(e) => {
					if (e.key === 'Enter') commitNewVar()
					if (e.key === 'Escape') {
						setAddingKind(null)
						setNewVarKey('')
						setNewVarVal('')
					}
				}}
			/>
			<IconButton
				size="small"
				disabled={busy || !newVarKey.trim()
					|| (kind === 'dt' && newVarVal.trim() !== '' && fromDatetimeLocalValue(newVarVal) == null)}
				aria-label={t.selection.varSet}
				onClick={commitNewVar}
			>
				<CheckOutlined fontSize="small" />
			</IconButton>
			<IconButton
				size="small"
				aria-label={t.selection.cancelAdd}
				onClick={() => {
					setAddingKind(null)
					setNewVarKey('')
					setNewVarVal('')
				}}
			>
				<ClearOutlined fontSize="small" />
			</IconButton>
		</AddBar>
	)

	if (uuids.length === 0) {
		return (
			<Root>
				<EmptyTabPlaceholder
					fill
					icon={PlaylistAddOutlined}
					message={t.selection.emptySelection}
				/>
			</Root>
		)
	}

	return (
		<Root>
			<Box display="flex" alignItems="center" justifyContent="space-between" gap={1}>
				<Box minWidth={0}>
					<Typography variant="subtitle2" fontWeight={700}>
						{t.selection.title}
					</Typography>
					{label
						? (
							<Typography variant="caption" color="text.secondary" noWrap title={label}>
								{label}
							</Typography>
						)
						: null}
					<Typography variant="body2">{t.selection.files(uuids.length)}</Typography>
				</Box>
				{onClear
					? (
						<Button size="small" onClick={onClear}>
							{t.selection.clearSelection}
						</Button>
					)
					: null}
			</Box>

			<CompactTabs
				value={tab}
				onChange={(_e, next: InnerTab) => setTab(next)}
				variant="fullWidth"
			>
				<Tab value="tags" label={t.selection.tabTags} />
				<Tab value="vars" label={t.selection.tabVars} />
				<Tab value="actions" label={t.selection.tabActions} />
			</CompactTabs>

			{busy || (loading && tab === 'vars')
				? (
					<Box display="flex" alignItems="center" gap={1}>
						<CircularProgress size={16} />
						<Typography variant="caption">{t.selection.loading}</Typography>
					</Box>
				)
				: null}

			{tab === 'tags' && (
				<TabBody>
					<Box display="flex" justifyContent="flex-end">
						{!addingTag
							? (
								<Tooltip title={t.selection.addTag}>
									<IconButton
										size="small"
										disabled={busy}
										aria-label={t.selection.addTag}
										onClick={() => setAddingTag(true)}
									>
										<AddOutlined fontSize="small" />
									</IconButton>
								</Tooltip>
							)
							: null}
					</Box>
					{addingTag
						? (
							<AddBar>
								<Autocomplete
									freeSolo
									size="small"
									options={tagAddOptions}
									inputValue={newTag}
									openOnFocus
									onInputChange={(_, value) => setNewTag(value)}
									onChange={(_, value) => {
										if (typeof value === 'string') setNewTag(value)
									}}
									slotProps={keySuggestSlotProps}
									sx={{ flex: 1, minWidth: 96 }}
									renderInput={(params) => (
										<EditorField
											{...params}
											autoFocus
											placeholder={t.selection.addTagPlaceholder}
											onKeyDown={(e) => {
												if (e.key === 'Enter') commitNewTag()
												if (e.key === 'Escape') {
													setAddingTag(false)
													setNewTag('')
												}
											}}
										/>
									)}
								/>
								<IconButton
									size="small"
									disabled={busy || !newTag.trim()}
									aria-label={t.selection.tagSetAll}
									onClick={commitNewTag}
								>
									<CheckOutlined fontSize="small" />
								</IconButton>
								<IconButton
									size="small"
									aria-label={t.selection.cancelAdd}
									onClick={() => {
										setAddingTag(false)
										setNewTag('')
									}}
								>
									<ClearOutlined fontSize="small" />
								</IconButton>
							</AddBar>
						)
						: null}
					{tagRows.length === 0 && !addingTag
						? (
							<EmptyTabPlaceholder
								fill
								icon={LabelOffOutlined}
								message={t.selection.emptyTags}
							/>
						)
						: (
							<Table>
								{tagRows.map((row) => {
									const stateLabel = row.current === 'all'
										? t.selection.tagStateAll
										: row.current === 'partial'
										? t.selection.tagStatePartial
										: '—'
									const dirty = row.current === 'none'
										? true
										: row.current !== row.baseline
									return (
										<Row key={row.tag}>
											<Typography variant="body2" noWrap title={row.tag}>{row.tag}</Typography>
											<StateChip>{stateLabel}</StateChip>
											<Actions>
												<Tooltip title={t.selection.tagSetAll}>
													<span>
														<IconButton
															size="small"
															disabled={busy || row.current === 'all'}
															onClick={() => void setTagAll(row.tag)}
														>
															<CheckOutlined fontSize="small" />
														</IconButton>
													</span>
												</Tooltip>
												<Tooltip title={t.selection.tagClearAll}>
													<span>
														<IconButton
															size="small"
															disabled={busy || row.current === 'none'}
															onClick={() => clearTagAll(row.tag)}
														>
															<ClearOutlined fontSize="small" />
														</IconButton>
													</span>
												</Tooltip>
												<Tooltip title={t.selection.tagRevert}>
													<span>
														<IconButton
															size="small"
															disabled={busy || !dirty}
															onClick={() => revertTag(row.tag)}
														>
															<UndoOutlined fontSize="small" />
														</IconButton>
													</span>
												</Tooltip>
											</Actions>
										</Row>
									)
								})}
							</Table>
						)}
				</TabBody>
			)}

			{tab === 'vars' && (
				<TabBody>
					<Box>
						<SectionHead>
							<SectionLabel>{t.selection.sectionRoot}</SectionLabel>
						</SectionHead>
						{renderVarRows(rootRows)}
					</Box>

					<Box>
						<SectionHead>
							<SectionLabel>{t.selection.sectionDt}</SectionLabel>
							{addingKind !== 'dt'
								? (
									<Tooltip title={t.selection.addVarDt}>
										<IconButton
											size="small"
											disabled={busy}
											aria-label={t.selection.addVarDt}
											onClick={() => {
												setAddingKind('dt')
												setNewVarKey('')
												setNewVarVal('')
												setEditVarId(null)
											}}
										>
											<AddOutlined fontSize="small" />
										</IconButton>
									</Tooltip>
								)
								: null}
						</SectionHead>
						{addingKind === 'dt' ? renderAddBar('dt') : null}
						{dtRows.length > 0 ? renderVarRows(dtRows) : null}
					</Box>

					<Box>
						<SectionHead>
							<SectionLabel>{t.selection.sectionFields}</SectionLabel>
							{addingKind !== 'string'
								? (
									<Tooltip title={t.selection.addVar}>
										<IconButton
											size="small"
											disabled={busy}
											aria-label={t.selection.addVar}
											onClick={() => {
												setAddingKind('string')
												setNewVarKey('')
												setNewVarVal('')
												setEditVarId(null)
											}}
										>
											<AddOutlined fontSize="small" />
										</IconButton>
									</Tooltip>
								)
								: null}
						</SectionHead>
						{addingKind === 'string' ? renderAddBar('string') : null}
						{stringRows.length > 0 ? renderVarRows(stringRows) : null}
					</Box>
				</TabBody>
			)}

			{tab === 'actions' && (
				<TabBody>
					{actionError ? <Alert severity="error" onClose={() => setActionError(null)}>{actionError}</Alert> : null}
					{actionMessage ? <Alert severity="success" onClose={() => setActionMessage(null)}>{actionMessage}</Alert> : null}
					<Autocomplete
						size="small"
						options={storages}
						value={storages.find((storage) => storage.id === storageId) ?? null}
						getOptionLabel={(storage) => storage.name}
						isOptionEqualToValue={(option, value) => option.id === value.id}
						onChange={(_, storage) => setStorageId(storage?.id ?? '')}
						renderInput={(params) => (
							<TextField {...params} label={t.selection.storageLabel} placeholder={t.selection.selectStorage} />
						)}
					/>
					<Box display="flex" flexDirection="column" gap={1}>
						<Tooltip
							title={uuids.length === 0
								? t.selection.connectDisabledEmpty
								: connectItems == null
								? t.selection.connectDisabledNotGrouped
								: ''}
						>
							<span>
								<Button
									fullWidth
									size="small"
									variant="contained"
									disabled={busy || !storageId || !connectItems?.length}
									onClick={() => void connectSelection()}
								>
									{t.selection.connectStorage}
								</Button>
							</span>
						</Tooltip>
						<Button
							fullWidth
							size="small"
							variant="outlined"
							disabled={busy || !storageId || uuids.length === 0}
							onClick={() => void disconnectSelection()}
						>
							{t.selection.disconnectStorage}
						</Button>
						<Box display="flex" alignItems="center">
							<Checkbox
								size="small"
								checked={cleanAfter}
								onChange={(_, checked) => setCleanAfter(checked)}
							/>
							<Typography variant="caption">{t.selection.cleanAfterDisconnect}</Typography>
						</Box>
					</Box>
				</TabBody>
			)}

			<ConfirmDialog
				open={pendingMixed != null}
				title={t.selection.mixedConfirmTitle}
				message={t.selection.mixedConfirmMessage(uuids.length)}
				confirmText={t.selection.mixedConfirm}
				cancelText={t.selection.cancelAdd}
				confirmColor="warning"
				loading={busy}
				onClose={() => setPendingMixed(null)}
				onConfirm={() => {
					if (!pendingMixed) return
					void doApplyVar(pendingMixed.kind, pendingMixed.key, pendingMixed.value)
				}}
			/>
		</Root>
	)
}
