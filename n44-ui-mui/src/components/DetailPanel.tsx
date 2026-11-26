import AddOutlined from '@mui/icons-material/AddOutlined'
import CheckOutlined from '@mui/icons-material/CheckOutlined'
import ClearOutlined from '@mui/icons-material/ClearOutlined'
import CloseOutlined from '@mui/icons-material/CloseOutlined'
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined'
import EditOutlined from '@mui/icons-material/EditOutlined'
import FolderOffOutlined from '@mui/icons-material/FolderOffOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import FullscreenOutlined from '@mui/icons-material/FullscreenOutlined'
import ImageNotSupportedOutlined from '@mui/icons-material/ImageNotSupportedOutlined'
import OpenInNewOutlined from '@mui/icons-material/OpenInNewOutlined'
import TouchAppOutlined from '@mui/icons-material/TouchAppOutlined'
import {
	Alert,
	Autocomplete,
	Box,
	Button,
	Chip,
	CircularProgress,
	Dialog,
	DialogContent,
	DialogTitle,
	IconButton,
	Link,
	Tab,
	Tabs,
	TextField,
	Tooltip,
	Typography,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import { convertFileSrc } from '@tauri-apps/api/core'
import {
	type AFileDetail,
	type AFileInfoEntry,
	copyText,
	type FileInstanceDto,
	formatBytes,
	formatMetadataInfo,
	formatMonthYear,
	formatUnix,
	getAfile,
	getFilterFacets,
	type Locale,
	metadataFieldLabel,
	metadataInfoLabel,
	mimeLabel,
	openExternalUrl,
	openWithDefaultApp,
	type PdfPreviewDto,
	previewPdfMarkdown,
	revealInFolder,
	updateAfileDescription,
	updateAfileName,
	updateAfileTags,
	updateAfileUserDtField,
	updateAfileUserField,
	useI18n,
} from 'n44-ui-core'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { loadKnownDatetimeKeys } from '../lib/knownDatetimeKeys'
import { loadKnownInfoKeys } from '../lib/knownInfoKeys'
import { mergeKnownTags } from '../lib/knownTags'
import { AFileJsonView } from './AFileJsonView'
import { EmptyTabPlaceholder } from './EmptyTabPlaceholder'
import { PdfMarkdownView } from './PdfMarkdownView'
import { ZoomablePreview } from './ZoomablePreview'

const Root = styled(Box)(({ theme }) => ({
	height: '100%',
	maxHeight: '100%',
	minHeight: 0,
	overflow: 'auto',
	padding: theme.spacing(1.5, 1.75),
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.75),
	backgroundColor: theme.palette.background.paper,
	boxSizing: 'border-box',
}))

const Section = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	flexShrink: 0,
}))

const TabSection = styled(Section)({
	flex: 1,
	flexShrink: 1,
	minHeight: 0,
	overflow: 'auto',
})

const TitleRow = styled(Section)(({ theme }) => ({
	gap: theme.spacing(0.75),
}))

const NameRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.5),
	minWidth: 0,
}))

const DescRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'flex-start',
	gap: theme.spacing(0.5),
}))

const MetaLine = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	alignItems: 'baseline',
	gap: theme.spacing(0.25, 1.25),
	fontSize: theme.typography.pxToRem(13),
	color: theme.palette.text.secondary,
}))

const Separator = styled('span')(({ theme }) => ({
	color: theme.palette.text.disabled,
}))

const InfoFlat = styled(Box)(({ theme }) => ({
	flex: 1,
	minWidth: 0,
	fontSize: theme.typography.pxToRem(12),
	color: theme.palette.text.secondary,
	lineHeight: 1.45,
	overflowWrap: 'anywhere',
}))

const InfoVal = styled('span')({
	fontWeight: 600,
	color: 'inherit',
})

const FlatSep = styled('span')(({ theme }) => ({
	color: theme.palette.text.disabled,
}))

const SectionHead = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'flex-start',
	justifyContent: 'space-between',
	gap: theme.spacing(1),
	minHeight: 28,
}))

const CompactTabs = styled(Tabs)(({ theme }) => ({
	minHeight: 32,
	flex: 1,
	minWidth: 0,
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
	'& .MuiTab-root': {
		minHeight: 32,
		padding: '0 10px',
		textTransform: 'none',
		fontSize: 12,
	},
}))

const TabHeaderRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	minWidth: 0,
}))

const SquareIconButton = styled(IconButton)(({ theme }) => ({
	width: 32,
	height: 32,
	padding: 0,
	flexShrink: 0,
	borderRadius: theme.shape.borderRadius,
	border: `1px solid ${theme.palette.divider}`,
	fontSize: 18,
}))

const PreviewDialogTitle = styled(DialogTitle)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
	padding: theme.spacing(1, 1.5),
	minHeight: 48,
	flexShrink: 0,
}))

const PreviewDialogContent = styled(DialogContent)(({ theme }) => ({
	display: 'flex',
	alignItems: 'stretch',
	justifyContent: 'center',
	flex: 1,
	minHeight: 0,
	padding: 0,
	backgroundColor: theme.palette.action.hover,
	overflow: 'hidden',
}))

const InfoEdit = styled(Box)(({ theme }) => ({
	display: 'flex',
	gap: theme.spacing(0.5),
	alignItems: 'center',
	flexWrap: 'nowrap',
	width: '100%',
	minWidth: 0,
	padding: theme.spacing(0.75),
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
}))

const InstanceCard = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(0.75),
	padding: theme.spacing(1, 1.25),
	borderRadius: theme.shape.borderRadius,
	border: `1px solid ${theme.palette.divider}`,
}))

const InstanceTop = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	fontSize: theme.typography.pxToRem(13),
	minWidth: 0,
}))

const StatusDot = styled('span', {
	shouldForwardProp: (prop) => prop !== 'online',
})<{ online: boolean }>(({ online, theme }) => ({
	width: 8,
	height: 8,
	borderRadius: '50%',
	flexShrink: 0,
	backgroundColor: online ? theme.palette.success.main : theme.palette.text.disabled,
}))

const VolumeName = styled('span')({
	fontWeight: 600,
	minWidth: 0,
	flex: 1,
	overflowWrap: 'anywhere',
	wordBreak: 'break-word',
})

const FileNameRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.5),
	minWidth: 0,
}))

const FileName = styled('span')(({ theme }) => ({
	fontWeight: 700,
	fontSize: theme.typography.pxToRem(13),
	overflowWrap: 'anywhere',
	wordBreak: 'break-word',
}))

const InstancePath = styled(Box)(({ theme }) => ({
	marginTop: theme.spacing(0.25),
	fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
	fontSize: theme.typography.pxToRem(12),
	color: theme.palette.text.secondary,
	overflowWrap: 'anywhere',
	wordBreak: 'break-word',
	whiteSpace: 'pre-wrap',
}))

const DateLine = styled(Box)(({ theme }) => ({
	fontSize: theme.typography.pxToRem(12),
	fontWeight: 700,
	color: theme.palette.text.secondary,
}))

const ActionRow = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	flexShrink: 0,
	gap: theme.spacing(0.25),
}))

const PreviewBox = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	minHeight: 160,
	maxHeight: 360,
	backgroundColor: theme.palette.action.hover,
	borderRadius: theme.shape.borderRadius,
	overflow: 'hidden',
	padding: theme.spacing(1),
}))

const PdfPreviewPane = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	flex: 1,
	minHeight: 160,
	maxHeight: 360,
}))

const PdfPreviewToolbar = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
	flexShrink: 0,
	flexWrap: 'wrap',
}))

const PreviewImage = styled('img')({
	maxWidth: '100%',
	maxHeight: 344,
	objectFit: 'contain',
})

const SmallIconButton = styled(IconButton)({
	width: 28,
	height: 28,
	fontSize: 15,
})

const CompactTextField = styled(TextField)({
	'& .MuiInputBase-root': {
		minHeight: 32,
		fontSize: 13,
	},
})

/** Shared compact field for key/value editors (info + selection). */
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

function isMac(): boolean {
	return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
}

function infoValue(entry: AFileInfoEntry, emDash: string, locale: Locale): string {
	const metadataValue = formatMetadataInfo(entry, locale)
	if (metadataValue != null) return metadataValue
	if (entry.val_string != null) return entry.val_string
	if (entry.val_number != null) return String(entry.val_number)
	if (entry.val_bool != null) return entry.val_bool ? 'true' : 'false'
	if (entry.val_date != null) return formatUnix(entry.val_date)
	return emDash
}

function infoEntryLabel(entry: AFileInfoEntry, locale: Locale): string {
	if (entry.key.startsWith('exif_')) {
		return metadataFieldLabel(entry.key.slice('exif_'.length), locale, 'exif')
	}
	return metadataInfoLabel(entry.key, locale) ?? entry.key
}

function openStreetMapUrl(latitude: number, longitude: number): string {
	return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`
}

function instanceFileName(instance: FileInstanceDto): string {
	return instance.extension
		? `${instance.file_name}.${instance.extension}`
		: instance.file_name
}

function instanceDisplayPath(instance: FileInstanceDto): string {
	if (instance.absolute_path) return instance.absolute_path
	const name = instanceFileName(instance)
	const dir = instance.path === '/' ? '' : instance.path.replace(/\/$/, '')
	return dir ? `${dir}/${name}` : `/${name}`
}

function pickPreviewInstance(instances: FileInstanceDto[]): FileInstanceDto | null {
	const online = instances.filter((instance) => instance.is_online && instance.absolute_path)
	if (online.length === 0) return null
	return online.find((instance) => instance.preview_priority) ?? online[0] ?? null
}

const HARD_IMAGE_MIME = [
	'image/heic',
	'image/heif',
	'image/tiff',
	'image/vnd.adobe.photoshop',
]

const SIMPLE_IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'])

function isSimpleImagePreview(
	mime: string | null,
	mediaType: string | null,
	extension: string | null,
): boolean {
	const normalizedMime = mime?.toLowerCase() ?? ''
	if (normalizedMime.startsWith('image/')) {
		return !HARD_IMAGE_MIME.some((hardMime) => normalizedMime.startsWith(hardMime))
	}
	const normalizedExtension = (extension ?? '').toLowerCase()
	if (SIMPLE_IMAGE_EXT.has(normalizedExtension)) return true
	return mediaType === 'Image' && SIMPLE_IMAGE_EXT.has(normalizedExtension)
}

function isPdfPreview(mime: string | null, extension: string | null): boolean {
	if ((mime ?? '').toLowerCase() === 'application/pdf') return true
	return (extension ?? '').toLowerCase() === 'pdf'
}

type DetailTab = 'preview' | 'instances' | 'data'

function defaultDetailTab(detail: AFileDetail): DetailTab {
	const previewInstance = pickPreviewInstance(detail.instances)
	if (!previewInstance) return 'instances'
	if (isSimpleImagePreview(detail.mime_type, detail.media_type, previewInstance.extension)) {
		return 'preview'
	}
	if (isPdfPreview(detail.mime_type, previewInstance.extension)) {
		return 'preview'
	}
	return 'instances'
}

function dataTabValue(detail: AFileDetail) {
	return {
		...detail,
		info: Object.fromEntries(
			detail.info.map((entry) => [
				entry.key,
				entry.val_string ?? entry.val_number ?? entry.val_bool ?? entry.val_date,
			]),
		),
		user_fields: Object.fromEntries(detail.user_fields.map((entry) => [entry.key, entry.value])),
		user_dt_fields: Object.fromEntries(
			detail.user_dt_fields.map((entry) => [entry.key, entry.value]),
		),
	}
}

function fromDatetimeLocalValue(value: string): number | null {
	if (!value.trim()) return null
	const ms = new Date(value).getTime()
	if (Number.isNaN(ms)) return null
	return Math.floor(ms / 1000)
}

function buildFlatInfoNodes(
	info: AFileInfoEntry[],
	locale: Locale,
	emDash: string,
	gpsLabel: string,
	osmLabel: string,
	onOpenOsm: (lat: number, lon: number) => void,
): ReactNode[] {
	const byKey = new Map(info.map((entry) => [entry.key, entry]))
	const skipped = new Set<string>()
	const nodes: ReactNode[] = []

	for (const entry of info) {
		if (skipped.has(entry.key)) continue

		if (entry.key.endsWith('_gps_lat') && entry.val_number != null) {
			const lonKey = `${entry.key.slice(0, -'_gps_lat'.length)}_gps_lon`
			const lonEntry = byKey.get(lonKey)
			if (lonEntry?.val_number != null) {
				skipped.add(lonKey)
				const lat = entry.val_number
				const lon = lonEntry.val_number
				const coords = `${lat.toFixed(6)}, ${lon.toFixed(6)}`
				nodes.push(
					<span key={entry.key}>
						{gpsLabel}: <InfoVal>{coords}</InfoVal>
						{' '}
						<Link
							component="button"
							type="button"
							underline="hover"
							sx={{ fontSize: 'inherit', verticalAlign: 'baseline', fontWeight: 600 }}
							onClick={() => onOpenOsm(lat, lon)}
						>
							{osmLabel}
						</Link>
					</span>,
				)
				continue
			}
		}
		if (entry.key.endsWith('_gps_lon') && skipped.has(entry.key)) continue

		const label = infoEntryLabel(entry, locale)
		const value = infoValue(entry, emDash, locale)
		nodes.push(
			<span key={entry.key}>
				{label}: <InfoVal>{value}</InfoVal>
			</span>,
		)
	}
	return nodes
}

export type Props = {
	uuid: string | null
	refreshKey?: number
	onChanged: () => void
}

export function DetailPanel({ uuid, refreshKey = 0, onChanged }: Props) {
	const { locale, t } = useI18n()
	const [detail, setDetail] = useState<AFileDetail | null>(null)
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [tagOptions, setTagOptions] = useState<string[]>([])
	const [userFieldAdd, setUserFieldAdd] = useState(false)
	const [userFieldKey, setUserFieldKey] = useState('')
	const [userFieldVal, setUserFieldVal] = useState('')
	const [userDtAdd, setUserDtAdd] = useState(false)
	const [userDtKey, setUserDtKey] = useState('')
	const [userDtVal, setUserDtVal] = useState('')
	const [nameEdit, setNameEdit] = useState(false)
	const [nameDraft, setNameDraft] = useState('')
	const [descDraft, setDescDraft] = useState('')
	const [tab, setTab] = useState<DetailTab>('preview')
	const [previewFailed, setPreviewFailed] = useState(false)
	const [previewOpen, setPreviewOpen] = useState(false)
	const [pdfPreview, setPdfPreview] = useState<PdfPreviewDto | null>(null)
	const [pdfLoading, setPdfLoading] = useState(false)
	const [pdfFullLoading, setPdfFullLoading] = useState(false)
	const [pdfError, setPdfError] = useState<string | null>(null)
	const [knownInfoKeys, setKnownInfoKeys] = useState<string[]>(() => loadKnownInfoKeys())
	const [knownDatetimeKeys, setKnownDatetimeKeys] = useState<string[]>(() => loadKnownDatetimeKeys())

	useEffect(() => {
		void refreshKey
		if (!uuid) {
			setDetail(null)
			return
		}
		let cancelled = false
		setLoading(true)
		setError(null)
		setUserFieldAdd(false)
		setUserDtAdd(false)
		setNameEdit(false)
		setPreviewFailed(false)
		setPreviewOpen(false)
		setPdfPreview(null)
		setPdfLoading(false)
		setPdfFullLoading(false)
		setPdfError(null)
		setKnownInfoKeys(loadKnownInfoKeys())
		setKnownDatetimeKeys(loadKnownDatetimeKeys())
		void Promise.all([getAfile(uuid), getFilterFacets().catch(() => null)])
			.then(([result, facets]) => {
				if (cancelled) return
				setTagOptions(mergeKnownTags(facets?.tags ?? []))
				if (result) {
					setDetail(result)
					setDescDraft(result.description ?? '')
					setNameDraft(result.name)
					setTab(defaultDetailTab(result))
				} else {
					setDetail(result)
				}
			})
			.catch((reason) => {
				if (!cancelled) setError(String(reason))
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [uuid, refreshKey])

	useEffect(() => {
		if (!previewOpen) return
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return
			event.preventDefault()
			event.stopImmediatePropagation()
			setPreviewOpen(false)
		}
		window.addEventListener('keydown', onKeyDown, true)
		return () => window.removeEventListener('keydown', onKeyDown, true)
	}, [previewOpen])

	const previewInstance = detail ? pickPreviewInstance(detail.instances) : null
	const canShowImage = detail && previewInstance
		? isSimpleImagePreview(detail.mime_type, detail.media_type, previewInstance.extension)
		: false
	const canShowPdf = detail && previewInstance
		? isPdfPreview(detail.mime_type, previewInstance.extension)
		: false
	let previewSrc: string | null = null
	if (canShowImage && previewInstance?.absolute_path && !previewFailed) {
		try {
			previewSrc = convertFileSrc(previewInstance.absolute_path)
		} catch {
			previewSrc = null
		}
	}

	// Auto: first 10 pages of text PDF (live, no cache).
	useEffect(() => {
		if (!detail || !canShowPdf || !previewInstance?.absolute_path) {
			setPdfPreview(null)
			setPdfError(null)
			setPdfLoading(false)
			return
		}
		const path = previewInstance.absolute_path
		let cancelled = false
		setPdfLoading(true)
		setPdfError(null)
		setPdfPreview(null)
		void previewPdfMarkdown(path, false)
			.then((result) => {
				if (cancelled) return
				setPdfPreview(result)
			})
			.catch((reason) => {
				if (!cancelled) setPdfError(String(reason))
			})
			.finally(() => {
				if (!cancelled) setPdfLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [detail?.uuid, canShowPdf, previewInstance?.absolute_path])

	const loadPdfFull = () => {
		const path = previewInstance?.absolute_path
		if (!path || pdfFullLoading) return
		setPdfFullLoading(true)
		setPdfError(null)
		void previewPdfMarkdown(path, true)
			.then((result) => {
				setPdfPreview(result)
			})
			.catch((reason) => {
				setPdfError(String(reason))
			})
			.finally(() => {
				setPdfFullLoading(false)
			})
	}

	const userFieldKeyOptions = useMemo(() => {
		const fromFile = (detail?.user_fields ?? []).map((entry) => entry.key)
		return [...new Set([...knownInfoKeys, ...fromFile])]
	}, [detail, knownInfoKeys])

	const userDtKeyOptions = useMemo(() => {
		const fromFile = (detail?.user_dt_fields ?? []).map((entry) => entry.key)
		return [...new Set([...knownDatetimeKeys, ...fromFile])]
	}, [detail, knownDatetimeKeys])

	const runFsAction = async (action: () => Promise<void>) => {
		try {
			await action()
		} catch (reason) {
			setError(String(reason))
		}
	}

	const saveTags = async (tags: string[]) => {
		if (!detail) return
		await updateAfileTags(detail.uuid, tags)
		setDetail({ ...detail, tags })
		onChanged()
	}

	const saveName = async () => {
		if (!detail) return
		const next = nameDraft.trim() || null
		await updateAfileName(detail.uuid, next)
		const refreshed = await getAfile(detail.uuid)
		if (refreshed) {
			setDetail(refreshed)
			setNameDraft(refreshed.name)
		}
		setNameEdit(false)
		onChanged()
	}

	const saveDescription = async () => {
		if (!detail) return
		const next = descDraft.trim() || null
		await updateAfileDescription(detail.uuid, next)
		setDetail({ ...detail, description: next })
		setDescDraft(next ?? '')
		onChanged()
	}

	const cancelDescription = () => {
		setDescDraft(detail?.description ?? '')
	}

	const refreshDetail = async () => {
		if (!detail) return
		const refreshed = await getAfile(detail.uuid)
		if (refreshed) setDetail(refreshed)
		onChanged()
	}

	const cancelUserFieldAdd = () => {
		setUserFieldAdd(false)
		setUserFieldKey('')
		setUserFieldVal('')
	}

	const commitUserFieldAdd = () => {
		const key = userFieldKey.trim()
		if (!key || !detail) return
		void updateAfileUserField(detail.uuid, key, userFieldVal.trim() || null)
			.then(() => refreshDetail())
			.then(cancelUserFieldAdd)
	}

	const cancelUserDtAdd = () => {
		setUserDtAdd(false)
		setUserDtKey('')
		setUserDtVal('')
	}

	const commitUserDtAdd = () => {
		const key = userDtKey.trim()
		if (!key || !detail) return
		const value = fromDatetimeLocalValue(userDtVal)
		void updateAfileUserDtField(detail.uuid, key, value)
			.then(() => refreshDetail())
			.then(cancelUserDtAdd)
	}

	if (!uuid) {
		return (
			<Root>
				<EmptyTabPlaceholder
					fill
					icon={TouchAppOutlined}
					message={t.detail.selectFile}
				/>
			</Root>
		)
	}

	if (loading && !detail) {
		return (
			<Root>
				<Box display="flex" alignItems="center" justifyContent="center" flex={1} gap={1}>
					<CircularProgress size={20} />
					<Typography>{t.detail.loading}</Typography>
				</Box>
			</Root>
		)
	}

	if (!detail) {
		return (
			<Root>
				{error
					? <Alert severity="error">{error}</Alert>
					: (
						<EmptyTabPlaceholder
							fill
							icon={FolderOffOutlined}
							message={t.detail.notFound}
						/>
					)}
			</Root>
		)
	}

	const revealLabel = isMac() ? t.detail.revealFinder : t.detail.revealExplorer
	const typeLine = [detail.media_type, mimeLabel(detail.mime_type)].filter(Boolean).join(' · ')
		|| t.common.emDash
	const pdfMarkdown = pdfPreview?.markdown ?? null
	const previewHint = (() => {
		if (!previewInstance) return t.detail.noOnlineCopy
		if (canShowPdf) {
			if (pdfLoading) return null
			if (pdfError) return pdfError || t.detail.pdfExtractFailed
			if (pdfPreview && !pdfPreview.has_text) return t.detail.pdfNoText
			if (pdfMarkdown) return null
			return t.detail.pdfExtractFailed
		}
		if (!canShowImage) return t.detail.simpleImagesOnly
		if (previewFailed || !previewSrc) return t.detail.previewLoadFailed
		return null
	})()
	const canOpenFullscreenPreview = Boolean(previewSrc)
		|| Boolean(canShowPdf && pdfMarkdown)
	const canOpenInSystem = Boolean(previewInstance?.absolute_path)

	const descDirty = descDraft !== (detail.description ?? '')
	const flatInfoNodes = buildFlatInfoNodes(
		detail.info,
		locale,
		t.common.emDash,
		t.detail.exifGps,
		t.detail.openStreetMap,
		(lat, lon) => {
			void runFsAction(() => openExternalUrl(openStreetMapUrl(lat, lon)))
		},
	)

	return (
		<Root>
			{error ? <Alert severity="error">{error}</Alert> : null}

			<TitleRow>
				<NameRow>
					{nameEdit
						? (
							<>
								<CompactTextField
									size="small"
									fullWidth
									value={nameDraft}
									onChange={(event) => setNameDraft(event.target.value)}
									onKeyDown={(event) => {
										if (event.key === 'Enter') void saveName()
										if (event.key === 'Escape') {
											setNameDraft(detail.name)
											setNameEdit(false)
										}
									}}
									autoFocus
								/>
								<SmallIconButton aria-label={t.detail.ok} onClick={() => void saveName()}>
									<CheckOutlined fontSize="small" />
								</SmallIconButton>
								<SmallIconButton
									aria-label={t.detail.cancelDescriptionAria}
									onClick={() => {
										setNameDraft(detail.name)
										setNameEdit(false)
									}}
								>
									<ClearOutlined fontSize="small" />
								</SmallIconButton>
							</>
						)
						: (
							<>
								<Typography variant="subtitle1" fontWeight={600} noWrap title={detail.name} sx={{ flex: 1, minWidth: 0 }}>
									{detail.name}
								</Typography>
								<Tooltip title={t.detail.editNameTooltip}>
									<SmallIconButton
										aria-label={t.detail.editNameAria}
										onClick={() => {
											setNameDraft(detail.name)
											setNameEdit(true)
										}}
									>
										<EditOutlined fontSize="small" />
									</SmallIconButton>
								</Tooltip>
							</>
						)}
				</NameRow>
				<DescRow>
					<CompactTextField
						size="small"
						fullWidth
						multiline
						minRows={2}
						maxRows={2}
						value={descDraft}
						placeholder={t.detail.descriptionPlaceholder}
						onChange={(event) => setDescDraft(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Enter' && !event.shiftKey) {
								event.preventDefault()
								if (descDirty) void saveDescription()
							}
							if (event.key === 'Escape') cancelDescription()
						}}
					/>
					{descDirty
						? (
							<Box display="flex" flexDirection="column">
								<SmallIconButton
									aria-label={t.detail.saveDescriptionAria}
									onClick={() => void saveDescription()}
								>
									<CheckOutlined fontSize="small" />
								</SmallIconButton>
								<SmallIconButton
									aria-label={t.detail.cancelDescriptionAria}
									onClick={cancelDescription}
								>
									<ClearOutlined fontSize="small" />
								</SmallIconButton>
							</Box>
						)
						: null}
				</DescRow>
				<MetaLine>
					<span>{typeLine}</span>
					<Separator>·</Separator>
					<span>{formatBytes(detail.logical_size)}</span>
					<Separator>·</Separator>
					<Tooltip title={formatUnix(detail.created_at)}>
						<span>{formatMonthYear(detail.created_at)}</span>
					</Tooltip>
					<Separator>→</Separator>
					<Tooltip title={formatUnix(detail.modified_at)}>
						<span>{formatMonthYear(detail.modified_at)}</span>
					</Tooltip>
				</MetaLine>
			</TitleRow>

			<Section>
				<Autocomplete
					multiple
					freeSolo
					size="small"
					options={tagOptions}
					value={detail.tags}
					noOptionsText={t.detail.noTagOptions}
					onChange={(_, values) => void saveTags(values)}
					slotProps={{ paper: { sx: autocompletePaperSx } }}
					sx={{
						'& .MuiAutocomplete-inputRoot': {
							maxHeight: 56,
							overflow: 'hidden',
							alignItems: 'flex-start',
						},
					}}
					renderTags={(value, getTagProps) =>
						value.map((tag, index) => {
							const { key, ...tagProps } = getTagProps({ index })
							return <Chip key={key} {...tagProps} label={tag} size="small" />
						})}
					renderInput={(params) => (
						<CompactTextField
							{...params}
							placeholder={t.detail.tagPlaceholder}
							inputProps={{
								...params.inputProps,
								'aria-label': t.detail.tags,
							}}
						/>
					)}
				/>
			</Section>

			<Section>
				<SectionHead>
					<Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
						{t.detail.userFields}
					</Typography>
					<InfoFlat>
						{detail.user_fields.length === 0
							? t.detail.empty
							: detail.user_fields.map((entry, index) => (
								<span key={entry.key}>
									{index > 0 ? <FlatSep>, </FlatSep> : null}
									{entry.key}: <InfoVal>{entry.value}</InfoVal>
								</span>
							))}
					</InfoFlat>
					{!userFieldAdd
						? (
							<Tooltip title={t.detail.addInfoTooltip}>
								<SmallIconButton
									aria-label={t.detail.addInfoAria}
									onClick={() => {
										setUserFieldAdd(true)
										setUserDtAdd(false)
										setUserFieldKey('')
										setUserFieldVal('')
									}}
								>
									<AddOutlined fontSize="small" />
								</SmallIconButton>
							</Tooltip>
						)
						: null}
				</SectionHead>
				{userFieldAdd
					? (
						<InfoEdit>
							<Autocomplete
								freeSolo
								size="small"
								options={userFieldKeyOptions}
								inputValue={userFieldKey}
								openOnFocus
								onInputChange={(_, value) => setUserFieldKey(value)}
								onChange={(_, value) => {
									if (typeof value === 'string') setUserFieldKey(value)
								}}
								slotProps={{ paper: { sx: autocompletePaperSx } }}
								sx={{ flex: '0 1 120px', minWidth: 96 }}
								renderInput={(params) => (
									<EditorField
										{...params}
										placeholder={t.detail.keyPlaceholder}
										autoFocus
									/>
								)}
							/>
							<EditorField
								size="small"
								placeholder={t.detail.valuePlaceholder}
								value={userFieldVal}
								onChange={(event) => setUserFieldVal(event.target.value)}
								sx={{ flex: 1, minWidth: 80 }}
								onKeyDown={(event) => {
									if (event.key === 'Enter') commitUserFieldAdd()
									if (event.key === 'Escape') cancelUserFieldAdd()
								}}
							/>
							<SmallIconButton
								aria-label={t.detail.ok}
								disabled={!userFieldKey.trim()}
								onClick={commitUserFieldAdd}
							>
								<CheckOutlined fontSize="small" />
							</SmallIconButton>
							<SmallIconButton
								aria-label={t.detail.cancelAddInfoAria}
								onClick={cancelUserFieldAdd}
							>
								<ClearOutlined fontSize="small" />
							</SmallIconButton>
						</InfoEdit>
					)
					: null}
			</Section>

			<Section>
				<SectionHead>
					<Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
						{t.detail.userDtFields}
					</Typography>
					<InfoFlat>
						{detail.user_dt_fields.length === 0
							? t.detail.empty
							: detail.user_dt_fields.map((entry, index) => (
								<span key={entry.key}>
									{index > 0 ? <FlatSep>, </FlatSep> : null}
									{entry.key}: <InfoVal>{formatUnix(entry.value)}</InfoVal>
								</span>
							))}
					</InfoFlat>
					{!userDtAdd
						? (
							<Tooltip title={t.detail.addUserDtTooltip}>
								<SmallIconButton
									aria-label={t.detail.addUserDtAria}
									onClick={() => {
										setUserDtAdd(true)
										setUserFieldAdd(false)
										setUserDtKey('')
										setUserDtVal('')
									}}
								>
									<AddOutlined fontSize="small" />
								</SmallIconButton>
							</Tooltip>
						)
						: null}
				</SectionHead>
				{userDtAdd
					? (
						<InfoEdit>
							<Autocomplete
								freeSolo
								size="small"
								options={userDtKeyOptions}
								inputValue={userDtKey}
								openOnFocus
								onInputChange={(_, value) => setUserDtKey(value)}
								onChange={(_, value) => {
									if (typeof value === 'string') setUserDtKey(value)
								}}
								slotProps={{ paper: { sx: autocompletePaperSx } }}
								sx={{ flex: '0 1 120px', minWidth: 96 }}
								renderInput={(params) => (
									<EditorField
										{...params}
										placeholder={t.detail.keyPlaceholder}
										autoFocus
									/>
								)}
							/>
							<EditorField
								size="small"
								type="datetime-local"
								placeholder={t.detail.dtValuePlaceholder}
								value={userDtVal}
								onChange={(event) => setUserDtVal(event.target.value)}
								sx={{ flex: 1, minWidth: 160 }}
								inputProps={{ step: 60 }}
								onKeyDown={(event) => {
									if (event.key === 'Enter') commitUserDtAdd()
									if (event.key === 'Escape') cancelUserDtAdd()
								}}
							/>
							<SmallIconButton
								aria-label={t.detail.ok}
								disabled={!userDtKey.trim() || fromDatetimeLocalValue(userDtVal) == null}
								onClick={commitUserDtAdd}
							>
								<CheckOutlined fontSize="small" />
							</SmallIconButton>
							<SmallIconButton
								aria-label={t.detail.cancelAddInfoAria}
								onClick={cancelUserDtAdd}
							>
								<ClearOutlined fontSize="small" />
							</SmallIconButton>
						</InfoEdit>
					)
					: null}
			</Section>

			<Section>
				<SectionHead>
					<Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>
						{t.detail.info}
					</Typography>
					<InfoFlat>
						{flatInfoNodes.length === 0
							? t.detail.empty
							: flatInfoNodes.map((node, index) => (
								<span key={index}>
									{index > 0 ? <FlatSep>, </FlatSep> : null}
									{node}
								</span>
							))}
					</InfoFlat>
				</SectionHead>
			</Section>

			<TabSection>
				<TabHeaderRow>
					<Tooltip title={t.detail.previewFullscreenTooltip}>
						<span>
							<SquareIconButton
								disabled={!canOpenFullscreenPreview}
								aria-label={t.detail.previewFullscreenAria}
								onClick={() => setPreviewOpen(true)}
							>
								<FullscreenOutlined fontSize="inherit" />
							</SquareIconButton>
						</span>
					</Tooltip>
					<Tooltip title={t.detail.openInSystemTooltip}>
						<span>
							<SquareIconButton
								disabled={!canOpenInSystem}
								aria-label={t.detail.openInSystemAria}
								onClick={() => {
									const path = previewInstance?.absolute_path
									if (path) void runFsAction(() => openWithDefaultApp(path))
								}}
							>
								<OpenInNewOutlined fontSize="inherit" />
							</SquareIconButton>
						</span>
					</Tooltip>
					<CompactTabs
						value={tab}
						onChange={(_, value: DetailTab) => setTab(value)}
						aria-label={`${t.detail.tabPreview} / ${t.detail.tabInstances(detail.instances.length)} / ${t.detail.tabData}`}
						variant="fullWidth"
					>
						<Tab value="preview" label={t.detail.tabPreview} />
						<Tab value="instances" label={t.detail.tabInstances(detail.instances.length)} />
						<Tab value="data" label={t.detail.tabData} />
					</CompactTabs>
				</TabHeaderRow>

				{tab === 'preview'
					? (
						canShowPdf
							? (
								pdfLoading
									? (
										<Box
											display="flex"
											alignItems="center"
											justifyContent="center"
											flex={1}
											minHeight={160}
											gap={1}
										>
											<CircularProgress size={20} />
											<Typography variant="body2" color="text.secondary">
												{t.detail.pdfLoading}
											</Typography>
										</Box>
									)
									: previewHint
									? (
										<EmptyTabPlaceholder
											fill
											icon={ImageNotSupportedOutlined}
											message={previewHint}
										/>
									)
									: pdfMarkdown
									? (
										<PdfPreviewPane>
											<PdfPreviewToolbar>
												<Typography variant="caption" color="text.secondary">
													{pdfPreview?.truncated
														? t.detail.pdfPreviewPages(
															pdfPreview.pages_returned,
															pdfPreview.page_count,
														)
														: t.detail.pdfFullDocument}
												</Typography>
												{pdfPreview?.truncated
													? (
														<Button
															size="small"
															variant="outlined"
															disabled={pdfFullLoading}
															onClick={loadPdfFull}
															startIcon={pdfFullLoading
																? <CircularProgress size={14} color="inherit" />
																: undefined}
														>
															{t.detail.pdfShowFull}
														</Button>
													)
													: null}
											</PdfPreviewToolbar>
											<PdfMarkdownView markdown={pdfMarkdown} />
										</PdfPreviewPane>
									)
									: (
										<EmptyTabPlaceholder
											fill
											icon={ImageNotSupportedOutlined}
											message={t.detail.pdfExtractFailed}
										/>
									)
							)
							: previewHint
							? (
								<EmptyTabPlaceholder
									fill
									icon={ImageNotSupportedOutlined}
									message={previewHint}
								/>
							)
							: (
								<PreviewBox>
									<PreviewImage
										src={previewSrc ?? undefined}
										alt={detail.name}
										onError={() => setPreviewFailed(true)}
									/>
								</PreviewBox>
							)
					)
					: tab === 'instances'
					? (
						detail.instances.length === 0
							? (
								<EmptyTabPlaceholder
									fill
									icon={FolderOffOutlined}
									message={t.detail.emptyInstances}
								/>
							)
							: (
								<Box display="flex" flexDirection="column" gap={1}>
									{detail.instances.map((instance) => {
										const online = instance.is_online
										const absolutePath = instance.absolute_path
										const canUseFileActions = online && Boolean(absolutePath)
										const volumeName = instance.volume_label?.trim() || null
										const volume = volumeName ?? instance.volume_uuid
										const fileName = instanceFileName(instance)
										return (
											<InstanceCard key={instance.id}>
												<InstanceTop>
													<StatusDot
														online={online}
														title={online ? t.volumes.online : t.volumes.offline}
													/>
													<Tooltip
														title={volumeName
															? t.detail.uuidTooltip(instance.volume_uuid)
															: t.detail.volumeNameMissing}
													>
														<VolumeName>
															{volume}
															{instance.preview_priority ? ` · ${t.detail.priority}` : ''}
														</VolumeName>
													</Tooltip>
													<ActionRow>
														<Tooltip title={revealLabel}>
															<span>
																<SmallIconButton
																	disabled={!canUseFileActions}
																	aria-label={revealLabel}
																	onClick={() =>
																		absolutePath
																		&& void runFsAction(() => revealInFolder(absolutePath))}
																>
																	<FolderOpenOutlined fontSize="small" />
																</SmallIconButton>
															</span>
														</Tooltip>
														<Tooltip title={t.detail.openTooltip}>
															<span>
																<SmallIconButton
																	disabled={!canUseFileActions}
																	aria-label={t.detail.openAria}
																	onClick={() =>
																		absolutePath
																		&& void runFsAction(() => openWithDefaultApp(absolutePath))}
																>
																	<OpenInNewOutlined fontSize="small" />
																</SmallIconButton>
															</span>
														</Tooltip>
													</ActionRow>
												</InstanceTop>
												<FileNameRow>
													<Tooltip title={t.detail.copyPathTooltip}>
														<span>
															<SmallIconButton
																disabled={!absolutePath}
																aria-label={t.detail.copyPathAria}
																onClick={() => absolutePath && void copyText(absolutePath)}
															>
																<ContentCopyOutlined fontSize="small" />
															</SmallIconButton>
														</span>
													</Tooltip>
													<FileName>{fileName}</FileName>
												</FileNameRow>
												<InstancePath>{instanceDisplayPath(instance)}</InstancePath>
												<DateLine>
													<Tooltip title={formatUnix(instance.birthtime)}>
														<span>{formatMonthYear(instance.birthtime)}</span>
													</Tooltip>
													{' → '}
													<Tooltip title={formatUnix(instance.mtime)}>
														<span>{formatMonthYear(instance.mtime)}</span>
													</Tooltip>
												</DateLine>
											</InstanceCard>
										)
									})}
								</Box>
							)
					)
					: (
						<AFileJsonView
							data={dataTabValue(detail)}
							copyLabel={t.detail.copyJsonAria}
							copyTooltip={t.detail.copyJsonTooltip}
						/>
					)}
			</TabSection>

			<Dialog
				fullScreen
				open={previewOpen && canOpenFullscreenPreview}
				onClose={() => setPreviewOpen(false)}
				PaperProps={{
					sx: {
						display: 'flex',
						flexDirection: 'column',
					},
				}}
			>
				<PreviewDialogTitle>
					<Typography variant="subtitle1" fontWeight={600} noWrap title={detail.name} sx={{ flex: 1, minWidth: 0 }}>
						{detail.name}
					</Typography>
					{canShowPdf && pdfPreview?.truncated
						? (
							<Button
								size="small"
								variant="outlined"
								disabled={pdfFullLoading}
								onClick={loadPdfFull}
								startIcon={pdfFullLoading
									? <CircularProgress size={14} color="inherit" />
									: undefined}
							>
								{t.detail.pdfShowFull}
							</Button>
						)
						: null}
					{pdfMarkdown
						? (
							<Tooltip title={t.detail.copyMarkdownTooltip}>
								<IconButton
									aria-label={t.detail.copyMarkdownAria}
									onClick={() => void copyText(pdfMarkdown)}
								>
									<ContentCopyOutlined />
								</IconButton>
							</Tooltip>
						)
						: null}
					<IconButton
						aria-label={t.detail.closePreviewAria}
						onClick={() => setPreviewOpen(false)}
						edge="end"
					>
						<CloseOutlined />
					</IconButton>
				</PreviewDialogTitle>
				<PreviewDialogContent dividers>
					{pdfMarkdown && canShowPdf
						? <PdfMarkdownView markdown={pdfMarkdown} fill />
						: previewSrc
						? (
							<ZoomablePreview
								src={previewSrc}
								alt={detail.name}
								onError={() => {
									setPreviewFailed(true)
									setPreviewOpen(false)
								}}
							/>
						)
						: null}
				</PreviewDialogContent>
			</Dialog>
		</Root>
	)
}
