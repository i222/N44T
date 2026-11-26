import {
	Button,
	Input,
	makeStyles,
	MessageBar,
	MessageBarBody,
	Spinner,
	Tab,
	TabList,
	Tag,
	TagPicker,
	TagPickerControl,
	TagPickerGroup,
	TagPickerInput,
	TagPickerList,
	TagPickerOption,
	Text,
	tokens,
	Tooltip,
} from '@fluentui/react-components'
import { AddRegular, CopyRegular, EditRegular, FolderOpenRegular, OpenRegular } from '@fluentui/react-icons'
import { convertFileSrc } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import {
	type AFileDetail,
	type AFileInfoEntry,
	copyText,
	type FileInstanceDto,
	formatBytes,
	formatMonthYear,
	formatUnix,
	getAfile,
	getFilterFacets,
	type Messages,
	openWithDefaultApp,
	revealInFolder,
	updateAfileTags,
	updateAfileUserField,
	mimeLabel,
	useI18n,
} from 'n44-ui-core'

const useStyles = makeStyles({
	root: {
		height: '100%',
		overflow: 'auto',
		padding: '12px 14px',
		display: 'flex',
		flexDirection: 'column',
		gap: '14px',
		backgroundColor: tokens.colorNeutralBackground1,
		borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
	},
	section: {
		display: 'flex',
		flexDirection: 'column',
		gap: '8px',
	},
	titleRow: {
		display: 'flex',
		flexDirection: 'column',
		gap: '6px',
	},
	metaLine: {
		display: 'flex',
		flexWrap: 'wrap',
		alignItems: 'baseline',
		gap: '6px 10px',
		fontSize: '13px',
		color: tokens.colorNeutralForeground2,
	},
	sep: {
		color: tokens.colorNeutralForeground4,
	},
	copyRow: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: '6px',
	},
	sectionHead: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: '8px',
		minHeight: '28px',
	},
	tagCloud: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: '4px',
		alignItems: 'center',
	},
	infoRow: {
		display: 'flex',
		alignItems: 'center',
		gap: '4px',
		fontSize: '13px',
		minHeight: '28px',
	},
	infoText: {
		flex: 1,
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
	infoEdit: {
		display: 'flex',
		gap: '6px',
		alignItems: 'center',
		flexWrap: 'wrap',
	},
	instance: {
		display: 'flex',
		flexDirection: 'column',
		gap: '4px',
		paddingBottom: '10px',
		marginBottom: '10px',
		borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
		':last-child': {
			borderBottom: 'none',
			marginBottom: 0,
			paddingBottom: 0,
		},
	},
	instanceTop: {
		display: 'flex',
		alignItems: 'center',
		gap: '6px',
		fontSize: '13px',
		minWidth: 0,
	},
	dot: {
		width: '8px',
		height: '8px',
		borderRadius: '50%',
		flexShrink: 0,
	},
	dotOnline: {
		backgroundColor: tokens.colorPaletteGreenForeground1,
	},
	dotOffline: {
		backgroundColor: tokens.colorNeutralForeground4,
	},
	vol: {
		fontWeight: 600,
		minWidth: 0,
		overflowWrap: 'anywhere',
		wordBreak: 'break-word',
	},
	path: {
		paddingLeft: '14px',
		fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
		fontSize: '12px',
		color: tokens.colorNeutralForeground2,
		overflowWrap: 'anywhere',
		wordBreak: 'break-word',
		whiteSpace: 'pre-wrap',
	},
	dateLine: {
		fontSize: '12px',
		color: tokens.colorNeutralForeground3,
		paddingLeft: '14px',
	},
	btnRow: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: '4px',
		paddingLeft: '14px',
	},
	muted: {
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
	},
	previewBox: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		minHeight: '160px',
		maxHeight: '360px',
		backgroundColor: tokens.colorNeutralBackground3,
		borderRadius: tokens.borderRadiusMedium,
		overflow: 'hidden',
		padding: '8px',
	},
	previewImg: {
		maxWidth: '100%',
		maxHeight: '344px',
		objectFit: 'contain',
	},
})

function isMac(): boolean {
	return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
}

function infoValue(e: AFileInfoEntry, emDash: string): string {
	if (e.val_string != null) return e.val_string
	if (e.val_number != null) return String(e.val_number)
	if (e.val_bool != null) return String(e.val_bool)
	if (e.val_date != null) return formatUnix(e.val_date)
	return emDash
}

function instanceDisplayPath(i: FileInstanceDto): string {
	if (i.absolute_path) return i.absolute_path
	const name = i.extension ? `${i.file_name}.${i.extension}` : i.file_name
	const dir = i.path === '/' ? '' : i.path.replace(/\/$/, '')
	return dir ? `${dir}/${name}` : `/${name}`
}

/** Prefer priority online volume, else first online with absolute path. */
function pickPreviewInstance(instances: FileInstanceDto[]): FileInstanceDto | null {
	const online = instances.filter((i) => i.is_online && i.absolute_path)
	if (online.length === 0) return null
	return online.find((i) => i.preview_priority) ?? online[0] ?? null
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
	const m = mime?.toLowerCase() ?? ''
	if (m.startsWith('image/')) {
		return !HARD_IMAGE_MIME.some((h) => m.startsWith(h))
	}
	const ext = (extension ?? '').toLowerCase()
	if (SIMPLE_IMAGE_EXT.has(ext)) return true
	return mediaType === 'Image' && SIMPLE_IMAGE_EXT.has(ext)
}

type DetailTab = 'preview' | 'instances'

type Props = {
	uuid: string | null
	/** Bump to force re-fetch (e.g. after volume label edit). */
	refreshKey?: number
	onChanged: () => void
}

export function DetailPanel({ uuid, refreshKey = 0, onChanged }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const [detail, setDetail] = useState<AFileDetail | null>(null)
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [tagEdit, setTagEdit] = useState(false)
	const [tagOptions, setTagOptions] = useState<string[]>([])
	const [infoAdd, setInfoAdd] = useState(false)
	const [infoKey, setInfoKey] = useState('')
	const [infoVal, setInfoVal] = useState('')
	const [editingInfoKey, setEditingInfoKey] = useState<string | null>(null)
	const [editInfoVal, setEditInfoVal] = useState('')
	const [tab, setTab] = useState<DetailTab>('preview')
	const [previewFailed, setPreviewFailed] = useState(false)

	useEffect(() => {
		if (!uuid) {
			setDetail(null)
			return
		}
		let cancelled = false
		setLoading(true)
		setError(null)
		setTagEdit(false)
		setInfoAdd(false)
		setEditingInfoKey(null)
		setTab('preview')
		setPreviewFailed(false)
		void getAfile(uuid)
			.then((d) => {
				if (!cancelled) setDetail(d)
			})
			.catch((e) => {
				if (!cancelled) setError(String(e))
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [uuid, refreshKey])

	const previewInstance = detail ? pickPreviewInstance(detail.instances) : null
	const canShowImage = detail && previewInstance
		? isSimpleImagePreview(detail.mime_type, detail.media_type, previewInstance.extension)
		: false
	let previewSrc: string | null = null
	if (canShowImage && previewInstance?.absolute_path && !previewFailed) {
		try {
			previewSrc = convertFileSrc(previewInstance.absolute_path)
		} catch {
			previewSrc = null
		}
	}

	const runFsAction = async (action: () => Promise<void>) => {
		try {
			await action()
		} catch (e) {
			setError(String(e))
		}
	}

	const openTagEdit = async () => {
		try {
			const facets = await getFilterFacets()
			setTagOptions(facets.tags)
		} catch {
			setTagOptions([])
		}
		setTagEdit(true)
	}

	const saveTags = async (tags: string[]) => {
		if (!detail) return
		await updateAfileTags(detail.uuid, tags)
		setDetail({ ...detail, tags })
		onChanged()
	}

	const saveUserField = async (key: string, value: string | null) => {
		if (!detail) return
		await updateAfileUserField(detail.uuid, key, value)
		const refreshed = await getAfile(detail.uuid)
		if (refreshed) setDetail(refreshed)
		onChanged()
	}

	if (!uuid) {
		return (
			<div className={styles.root}>
				<Text>{t.detail.selectFile}</Text>
			</div>
		)
	}

	if (loading && !detail) {
		return (
			<div className={styles.root}>
				<Spinner label={t.detail.loading} />
			</div>
		)
	}

	if (!detail) {
		return (
			<div className={styles.root}>
				{error
					? (
						<MessageBar intent="error">
							<MessageBarBody>{error}</MessageBarBody>
						</MessageBar>
					)
					: <Text>{t.detail.notFound}</Text>}
			</div>
		)
	}

	const revealLabel = isMac() ? t.detail.revealFinder : t.detail.revealExplorer
	const typeLine = [detail.media_type, mimeLabel(detail.mime_type)].filter(Boolean).join(' · ')
		|| t.common.emDash

	const previewHint = (() => {
		if (!previewInstance) return t.detail.noOnlineCopy
		if (!canShowImage) return t.detail.simpleImagesOnly
		if (previewFailed || !previewSrc) return t.detail.previewLoadFailed
		return null
	})()

	const volHint = previewInstance
		? ((previewInstance.volume_label && previewInstance.volume_label.trim())
			|| previewInstance.volume_uuid)
		: null

	return (
		<div className={styles.root}>
			{error
				? (
					<MessageBar intent="error">
						<MessageBarBody>{error}</MessageBarBody>
					</MessageBar>
				)
				: null}
			<div className={styles.titleRow}>
				<Text weight="semibold" size={400}>
					{detail.name}
				</Text>
				<div className={styles.copyRow}>
					<CopyBtn label={t.detail.copyId} value={detail.uuid} t={t} />
					<CopyBtn label={t.detail.copyHash} value={detail.full_hash} t={t} />
					<CopyBtn label={t.detail.copyFastHash} value={detail.fast_hash} t={t} />
				</div>
				<div className={styles.metaLine}>
					<span>{typeLine}</span>
					<span className={styles.sep}>·</span>
					<span>{formatBytes(detail.logical_size)}</span>
				</div>
				<div className={styles.metaLine}>
					<Tooltip content={formatUnix(detail.created_at)} relationship="description">
						<span>{formatMonthYear(detail.created_at)}</span>
					</Tooltip>
					<span className={styles.sep}>→</span>
					<Tooltip content={formatUnix(detail.modified_at)} relationship="description">
						<span>{formatMonthYear(detail.modified_at)}</span>
					</Tooltip>
				</div>
			</div>

			<div className={styles.section}>
				<div className={styles.sectionHead}>
					<Text weight="semibold" size={200}>{t.detail.tags}</Text>
					{!tagEdit
						? (
							<Tooltip content={t.detail.editTagsTooltip} relationship="label">
								<Button
									size="small"
									appearance="subtle"
									icon={<AddRegular />}
									aria-label={t.detail.editTagsAria}
									onClick={() => void openTagEdit()}
								/>
							</Tooltip>
						)
						: null}
				</div>
				{tagEdit
					? (
						<TagPicker
							size="medium"
							selectedOptions={detail.tags}
							onOptionSelect={(_, data) => {
								if (data.value === 'no-options') return
								void saveTags(data.selectedOptions)
							}}
						>
							<TagPickerControl>
								<TagPickerGroup>
									{detail.tags.map((tag) => (
										<Tag key={tag} value={tag} shape="rounded" size="extra-small" dismissible>
											{tag}
										</Tag>
									))}
								</TagPickerGroup>
								<TagPickerInput
									placeholder={t.detail.tagPlaceholder}
									aria-label={t.detail.tags}
									onKeyDown={(e) => {
										if (e.key === 'Enter') {
											const v = (e.target as HTMLInputElement).value.trim()
											if (v && !detail.tags.includes(v)) {
												void saveTags([...detail.tags, v])
												;(e.target as HTMLInputElement).value = ''
											}
										}
										if (e.key === 'Escape') setTagEdit(false)
									}}
								/>
							</TagPickerControl>
							<TagPickerList>
								{tagOptions.filter((t) => !detail.tags.includes(t)).length === 0
									? <TagPickerOption value="no-options">{t.detail.noTagOptions}</TagPickerOption>
									: tagOptions
										.filter((t) => !detail.tags.includes(t))
										.map((t) => (
											<TagPickerOption key={t} value={t} text={t}>
												{t}
											</TagPickerOption>
										))}
							</TagPickerList>
						</TagPicker>
					)
					: (
						<div className={styles.tagCloud}>
							{detail.tags.length === 0
								? <span className={styles.muted}>{t.detail.noTags}</span>
								: detail.tags.map((t) => <Tag key={t} shape="rounded" size="extra-small">{t}</Tag>)}
						</div>
					)}
			</div>

			<div className={styles.section}>
				<div className={styles.sectionHead}>
					<Text weight="semibold" size={200}>{t.detail.userFields}</Text>
					<Tooltip content={t.detail.addInfoTooltip} relationship="label">
						<Button
							size="small"
							appearance="subtle"
							icon={<AddRegular />}
							aria-label={t.detail.addInfoAria}
							onClick={() => {
								setInfoAdd(true)
								setInfoKey('')
								setInfoVal('')
							}}
						/>
					</Tooltip>
				</div>
				{detail.user_fields.map((e) => (
					<div key={e.key} className={styles.infoRow}>
						{editingInfoKey === e.key
							? (
								<div className={styles.infoEdit}>
									<span>{e.key}:</span>
									<Input
										size="small"
										value={editInfoVal}
										onChange={(_, d) => setEditInfoVal(d.value)}
										onKeyDown={(ev) => {
											if (ev.key === 'Enter') {
												void saveUserField(e.key, editInfoVal.trim() || null).then(() =>
													setEditingInfoKey(null)
												)
											}
											if (ev.key === 'Escape') setEditingInfoKey(null)
										}}
									/>
									<Button
										size="small"
										onClick={() =>
											void saveUserField(e.key, editInfoVal.trim() || null).then(() =>
												setEditingInfoKey(null)
											)}
									>
										{t.detail.ok}
									</Button>
								</div>
							)
							: (
								<>
									<span className={styles.infoText}>
										{e.key}: {e.value}
									</span>
									<Tooltip content={t.detail.copyValueTooltip} relationship="label">
										<Button
											size="small"
											appearance="subtle"
											icon={<CopyRegular />}
											aria-label={t.detail.copyAria}
											onClick={() => void copyText(e.value)}
										/>
									</Tooltip>
									<Tooltip content={t.detail.editTooltip} relationship="label">
										<Button
											size="small"
											appearance="subtle"
											icon={<EditRegular />}
											aria-label={t.detail.editAria}
											onClick={() => {
												setEditingInfoKey(e.key)
												setEditInfoVal(e.value)
											}}
										/>
									</Tooltip>
								</>
							)}
					</div>
				))}
				{infoAdd
					? (
						<div className={styles.infoEdit}>
							<Input
								size="small"
								placeholder={t.detail.keyPlaceholder}
								value={infoKey}
								onChange={(_, d) => setInfoKey(d.value)}
							/>
							<Input
								size="small"
								placeholder={t.detail.valuePlaceholder}
								value={infoVal}
								onChange={(_, d) => setInfoVal(d.value)}
								onKeyDown={(ev) => {
									if (ev.key === 'Enter' && infoKey.trim()) {
										void saveUserField(infoKey.trim(), infoVal.trim() || null).then(() => {
											setInfoAdd(false)
											setInfoKey('')
											setInfoVal('')
										})
									}
									if (ev.key === 'Escape') setInfoAdd(false)
								}}
							/>
							<Button
								size="small"
								disabled={!infoKey.trim()}
								onClick={() =>
									void saveUserField(infoKey.trim(), infoVal.trim() || null).then(() => {
										setInfoAdd(false)
										setInfoKey('')
										setInfoVal('')
									})}
							>
								OK
							</Button>
						</div>
					)
					: null}
				{detail.user_fields.length === 0 && !infoAdd
					? <span className={styles.muted}>{t.detail.empty}</span>
					: null}
			</div>

			<div className={styles.section}>
				<div className={styles.sectionHead}>
					<Text weight="semibold" size={200}>{t.detail.info}</Text>
				</div>
				{detail.info.map((e) => (
					<div key={e.key} className={styles.infoRow}>
						<span className={styles.infoText}>
							{e.key}: {infoValue(e, t.common.emDash)}
						</span>
						<Tooltip content={t.detail.copyValueTooltip} relationship="label">
							<Button
								size="small"
								appearance="subtle"
								icon={<CopyRegular />}
								aria-label={t.detail.copyAria}
								disabled={infoValue(e, t.common.emDash) === t.common.emDash}
								onClick={() => void copyText(infoValue(e, t.common.emDash))}
							/>
						</Tooltip>
					</div>
				))}
				{detail.info.length === 0
					? <span className={styles.muted}>{t.detail.empty}</span>
					: null}
			</div>

			<div className={styles.section}>
				<TabList
					size="small"
					selectedValue={tab}
					onTabSelect={(_, d) => setTab(d.value as DetailTab)}
				>
					<Tab value="preview">{t.detail.tabPreview}</Tab>
					<Tab value="instances">{t.detail.tabInstances(detail.instances.length)}</Tab>
				</TabList>

				{tab === 'preview'
					? (
						<>
							{volHint
								? (
									<span className={styles.muted}>
										{t.detail.source} {volHint}
										{previewInstance?.preview_priority ? ` · ${t.detail.priority}` : ''}
									</span>
								)
								: null}
							{previewHint
								? <span className={styles.muted}>{previewHint}</span>
								: (
									<div className={styles.previewBox}>
										<img
											className={styles.previewImg}
											src={previewSrc ?? undefined}
											alt={detail.name}
											onError={() => setPreviewFailed(true)}
										/>
									</div>
								)}
						</>
					)
					: (
						<>
							{detail.instances.map((i) => {
								const online = i.is_online
								const abs = i.absolute_path
								const canFs = online && !!abs
								const volName = (i.volume_label && i.volume_label.trim()) || null
								const vol = volName ?? i.volume_uuid
								return (
									<div key={i.id} className={styles.instance}>
										<div className={styles.instanceTop}>
											<span
												className={`${styles.dot} ${online ? styles.dotOnline : styles.dotOffline}`}
												title={online ? t.volumes.online : t.volumes.offline}
											/>
											<Tooltip
												content={volName
													? t.detail.uuidTooltip(i.volume_uuid)
													: t.detail.volumeNameMissing}
												relationship="description"
											>
												<span className={styles.vol}>
													{vol}
													{i.preview_priority ? ` · ${t.detail.priority}` : ''}
												</span>
											</Tooltip>
										</div>
										<div className={styles.path}>{instanceDisplayPath(i)}</div>
										<div className={styles.dateLine}>
											<Tooltip content={formatUnix(i.birthtime)} relationship="description">
												<span>{formatMonthYear(i.birthtime)}</span>
											</Tooltip>
											{' → '}
											<Tooltip content={formatUnix(i.mtime)} relationship="description">
												<span>{formatMonthYear(i.mtime)}</span>
											</Tooltip>
										</div>
										<div className={styles.btnRow}>
											<Tooltip content={t.detail.copyPathTooltip} relationship="label">
												<Button
													size="small"
													appearance="subtle"
													icon={<CopyRegular />}
													aria-label={t.detail.copyPathAria}
													disabled={!abs}
													onClick={() => abs && void copyText(abs)}
												/>
											</Tooltip>
											<Tooltip content={revealLabel} relationship="label">
												<Button
													size="small"
													appearance="subtle"
													icon={<FolderOpenRegular />}
													aria-label={revealLabel}
													disabled={!canFs}
													onClick={() => abs && void runFsAction(() => revealInFolder(abs))}
												/>
											</Tooltip>
											<Tooltip content={t.detail.openTooltip} relationship="label">
												<Button
													size="small"
													appearance="subtle"
													icon={<OpenRegular />}
													aria-label={t.detail.openAria}
													disabled={!canFs}
													onClick={() => abs && void runFsAction(() => openWithDefaultApp(abs))}
												/>
											</Tooltip>
										</div>
									</div>
								)
							})}
						</>
					)}
			</div>
		</div>
	)
}

function CopyBtn({
	label,
	value,
	t,
}: {
	label: string
	value: string | null | undefined
	t: Messages
}) {
	const missing = !value
	return (
		<Tooltip content={missing ? t.detail.noValue : t.detail.copyLabel(label)} relationship="label">
			<Button
				size="small"
				appearance="subtle"
				icon={<CopyRegular />}
				disabled={missing}
				onClick={() => value && void copyText(value)}
			>
				{missing ? `${label} ${t.common.emDash}` : label}
			</Button>
		</Tooltip>
	)
}
