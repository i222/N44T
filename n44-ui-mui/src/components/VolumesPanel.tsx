import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import {
	Alert,
	Box,
	Button,
	Checkbox,
	CircularProgress,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	InputAdornment,
	MenuItem,
	Paper,
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableRow,
	TextField,
	Tooltip,
	Typography,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import {
	cleanControlledOrphans,
	cloneControlledStorage,
	type ConflictPolicy,
	createControlledStorage,
	type ControlledStorageDto,
	deleteControlledStorage,
	executeControlledSync,
	formatBytes,
	formatUnix,
	getVolumes,
	isFsJobRunning,
	listControlledOrphans,
	listControlledStorages,
	pickScanDirectory,
	precheckControlledSync,
	refreshVolumesOnline,
	type SyncPrecheck,
	updateVolumeLabel,
	updateVolumePreviewPriority,
	useI18n,
	type VolumeDto,
} from 'n44-ui-core'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog'

const Root = styled('div')(({ theme }) => ({
	height: '100%',
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	padding: theme.spacing(1.5, 1.75),
	boxSizing: 'border-box',
	backgroundColor: theme.palette.background.default,
}))

const Toolbar = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: theme.spacing(2),
}))

const Actions = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
	flexShrink: 0,
}))

const VolumesTableContainer = styled(Paper)(({ theme }) => ({
	flex: '1 1 0',
	minHeight: 0,
	overflow: 'auto',
	borderColor: theme.palette.divider,
}))

const Section = styled(Box)({
	flex: '1 1 0',
	minHeight: 180,
	display: 'flex',
	flexDirection: 'column',
	gap: 6,
})

const VolumesTable = styled(Table)({
	width: '100%',
	tableLayout: 'auto',
})

const NameCell = styled(TableCell)({
	width: '32%',
	minWidth: 220,
})

const IdTableCell = styled(TableCell)({
	width: '36%',
	minWidth: 240,
})

const FitCell = styled(TableCell)({
	width: '1%',
	whiteSpace: 'nowrap',
})

const NameEditor = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	minWidth: 0,
}))

const LabelInput = styled(TextField)({
	flex: 1,
	minWidth: 0,
})

const IdCell = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
	minWidth: 0,
}))

const StatusDot = styled('span')({
	width: 8,
	height: 8,
	borderRadius: '50%',
	flexShrink: 0,
})

const OnlineDot = styled(StatusDot)(({ theme }) => ({
	backgroundColor: theme.palette.success.main,
}))

const OfflineDot = styled(StatusDot)(({ theme }) => ({
	backgroundColor: theme.palette.text.disabled,
}))

const IdText = styled('span')({
	minWidth: 0,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
})

const Loading = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	gap: theme.spacing(1),
	padding: theme.spacing(4),
}))

const CompactCell = styled(TableCell)({
	paddingTop: 4,
	paddingBottom: 4,
	height: 32,
})

type StorageDraft = {
	sourceId: string | null
	name: string
	volumeUuid: string
	rootPath: string
	description: string
}

type Props = {
	onClose: () => void
	onChanged?: () => void
}

export function VolumesPanel({ onClose, onChanged }: Props) {
	const { t } = useI18n()
	const [rows, setRows] = useState<VolumeDto[]>([])
	const [storages, setStorages] = useState<ControlledStorageDto[]>([])
	const [loading, setLoading] = useState(true)
	const [refreshingOnline, setRefreshingOnline] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [info, setInfo] = useState<string | null>(null)
	const [drafts, setDrafts] = useState<Record<string, string>>({})
	const [storageDraft, setStorageDraft] = useState<StorageDraft | null>(null)
	const [nonEmptyPath, setNonEmptyPath] = useState<string | null>(null)
	const [pendingDelete, setPendingDelete] = useState<ControlledStorageDto | null>(null)
	const [pendingClean, setPendingClean] = useState<{ storage: ControlledStorageDto; paths: string[] } | null>(null)
	const [syncState, setSyncState] = useState<{ storage: ControlledStorageDto; precheck: SyncPrecheck } | null>(null)
	const [busy, setBusy] = useState(false)

	const refresh = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			const [list, storageList] = await Promise.all([getVolumes(), listControlledStorages()])
			setRows(list)
			setStorages(storageList)
			const nextDrafts: Record<string, string> = {}
			for (const volume of list) nextDrafts[volume.volume_uuid] = volume.label ?? ''
			setDrafts(nextDrafts)
		} catch (e) {
			setError(String(e))
		} finally {
			setLoading(false)
		}
	}, [])

	const volumeNames = useMemo(
		() => new Map(rows.map((volume) => [volume.volume_uuid, volume.label || volume.volume_uuid])),
		[rows],
	)

	useEffect(() => {
		void refresh()
	}, [refresh])

	const saveLabel = async (volumeUuid: string) => {
		setError(null)
		try {
			const label = drafts[volumeUuid]?.trim() || null
			await updateVolumeLabel(volumeUuid, label)
			await refresh()
			onChanged?.()
		} catch (e) {
			setError(String(e))
		}
	}

	const togglePriority = async (volumeUuid: string, next: boolean) => {
		setError(null)
		try {
			await updateVolumePreviewPriority(volumeUuid, next)
			await refresh()
			onChanged?.()
		} catch (e) {
			setError(String(e))
		}
	}

	const onRefreshOnline = async () => {
		setRefreshingOnline(true)
		setError(null)
		setInfo(null)
		try {
			const stats = await refreshVolumesOnline()
			setInfo(
				t.volumes.refreshOnlineStats(
					stats.mounts_seen,
					stats.online_volume_ids,
					stats.instances_marked_online,
					stats.instances_marked_offline,
				),
			)
			await refresh()
			onChanged?.()
		} catch (e) {
			setError(String(e))
		} finally {
			setRefreshingOnline(false)
		}
	}

	const openCreate = (source?: ControlledStorageDto) => {
		const preferred = rows.find((volume) => volume.is_online) ?? rows[0]
		setStorageDraft({
			sourceId: source?.id ?? null,
			name: source ? `${source.name} copy` : '',
			volumeUuid: preferred?.volume_uuid ?? source?.volume_uuid ?? '',
			rootPath: source?.root_path ?? '/',
			description: source?.description ?? '',
		})
	}

	const submitStorage = async (forceNonEmpty = false) => {
		if (!storageDraft || !storageDraft.name.trim() || !storageDraft.volumeUuid || !storageDraft.rootPath.trim()) return
		setBusy(true)
		setError(null)
		try {
			const input = {
				name: storageDraft.name.trim(),
				volumeUuid: storageDraft.volumeUuid,
				rootPath: storageDraft.rootPath.trim(),
				description: storageDraft.description.trim() || null,
				forceNonEmpty,
			}
			const outcome = storageDraft.sourceId
				? await cloneControlledStorage({ sourceId: storageDraft.sourceId, ...input })
				: await createControlledStorage(input)
			if (outcome.status === 'needs_confirm_non_empty') {
				setNonEmptyPath(outcome.path)
				return
			}
			if ('result' in outcome && outcome.result.failed_afile_uuids.length > 0) {
				setInfo(t.controlledStorage.failedClone(outcome.result.failed_afile_uuids.length))
			}
			setStorageDraft(null)
			setNonEmptyPath(null)
			await refresh()
			onChanged?.()
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	const beginSync = async (storage: ControlledStorageDto, checkHashes: boolean) => {
		setBusy(true)
		setError(null)
		try {
			if (await isFsJobRunning()) throw new Error(t.controlledStorage.jobRunning)
			const precheck = await precheckControlledSync({ storageId: storage.id, checkHashes })
			setSyncState({ storage, precheck })
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	const executeSync = async (policy: ConflictPolicy) => {
		if (!syncState) return
		setBusy(true)
		setError(null)
		try {
			const result = await executeControlledSync({
				storageId: syncState.storage.id,
				conflictPolicy: policy,
			})
			setInfo(t.controlledStorage.syncResult(
				result.copied_count,
				formatBytes(result.copied_bytes),
				result.skipped_conflicts,
			))
			setSyncState(null)
			await refresh()
			onChanged?.()
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	const beginClean = async (storage: ControlledStorageDto) => {
		setBusy(true)
		setError(null)
		try {
			if (await isFsJobRunning()) throw new Error(t.controlledStorage.jobRunning)
			const paths = await listControlledOrphans(storage.id)
			if (paths.length === 0) setInfo(t.controlledStorage.cleanEmpty)
			else setPendingClean({ storage, paths })
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	const confirmClean = async () => {
		if (!pendingClean) return
		setBusy(true)
		try {
			const result = await cleanControlledOrphans({
				storageId: pendingClean.storage.id,
				action: { action: 'delete' },
			})
			setInfo(t.controlledStorage.cleanResult(result.affected))
			setPendingClean(null)
			await refresh()
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	const confirmDelete = async () => {
		if (!pendingDelete) return
		setBusy(true)
		try {
			await deleteControlledStorage(pendingDelete.id)
			setPendingDelete(null)
			await refresh()
			onChanged?.()
		} catch (cause) {
			setError(String(cause))
		} finally {
			setBusy(false)
		}
	}

	return (
		<Root>
			<Toolbar>
				<Typography variant="h6" component="h2">
					{t.volumes.title}
				</Typography>
				<Actions>
					<Button size="small" variant="contained" disabled={refreshingOnline} onClick={() => void onRefreshOnline()}>
						{t.volumes.refreshOnline}
					</Button>
					<Button size="small" variant="outlined" onClick={() => void refresh()}>
						{t.volumes.refreshList}
					</Button>
					<Button size="small" variant="text" onClick={onClose}>
						{t.volumes.close}
					</Button>
				</Actions>
			</Toolbar>

			<Typography variant="body2" color="text.secondary">
				{t.volumes.description}
			</Typography>
			{error && <Alert severity="error">{error}</Alert>}
			{info && <Alert severity="success">{info}</Alert>}

			{loading
				? (
					<Loading>
						<CircularProgress size={22} aria-label={t.volumes.loading} />
						<Typography variant="body2">{t.volumes.loading}</Typography>
					</Loading>
				)
				: (
					<Section>
						<VolumesTableContainer variant="outlined">
						<VolumesTable size="small">
							<TableHead>
								<TableRow>
									<NameCell>{t.volumes.colName}</NameCell>
									<IdTableCell>{t.volumes.colUuid}</IdTableCell>
									<FitCell>{t.volumes.colFs}</FitCell>
									<FitCell>{t.volumes.colInstances}</FitCell>
									<FitCell>{t.volumes.colMounted}</FitCell>
									<FitCell />
								</TableRow>
							</TableHead>
							<TableBody>
								{rows.length === 0
									? (
										<TableRow>
											<TableCell colSpan={6}>{t.volumes.empty}</TableCell>
										</TableRow>
									)
									: (
										rows.map((volume) => (
											<TableRow key={volume.volume_uuid} hover>
												<NameCell>
													<NameEditor>
														<Tooltip title={t.volumes.priorityTooltip}>
															<Checkbox
																size="small"
																checked={volume.preview_priority}
																onChange={(_, checked) => void togglePriority(volume.volume_uuid, checked)}
																inputProps={{ 'aria-label': t.volumes.priorityAria }}
															/>
														</Tooltip>
														<LabelInput
															size="small"
															value={drafts[volume.volume_uuid] ?? ''}
															onChange={(event) =>
																setDrafts((previous) => ({
																	...previous,
																	[volume.volume_uuid]: event.target.value,
																}))}
															inputProps={{ 'aria-label': t.volumes.colName }}
														/>
													</NameEditor>
												</NameCell>
												<IdTableCell>
													<IdCell>
														<Tooltip title={volume.is_online ? t.volumes.online : t.volumes.offline}>
															{volume.is_online
																? <OnlineDot aria-label={t.volumes.online} />
																: <OfflineDot aria-label={t.volumes.offline} />}
														</Tooltip>
														<IdText title={volume.volume_uuid}>{volume.volume_uuid}</IdText>
													</IdCell>
												</IdTableCell>
												<FitCell>{volume.fs_type}</FitCell>
												<FitCell>{volume.instance_count}</FitCell>
												<FitCell>{formatUnix(volume.last_mounted_at)}</FitCell>
												<FitCell>
													<Button size="small" variant="outlined" onClick={() => void saveLabel(volume.volume_uuid)}>
														{t.volumes.save}
													</Button>
												</FitCell>
											</TableRow>
										))
									)}
							</TableBody>
						</VolumesTable>
						</VolumesTableContainer>
					</Section>
				)}

			{!loading && (
				<Section>
					<Toolbar>
						<Typography variant="subtitle2">{t.controlledStorage.title}</Typography>
						<Button size="small" variant="contained" onClick={() => openCreate()} disabled={rows.length === 0 || busy}>
							{t.controlledStorage.create}
						</Button>
					</Toolbar>
					<VolumesTableContainer variant="outlined">
						<VolumesTable size="small">
							<TableHead>
								<TableRow>
									<CompactCell>{t.controlledStorage.colName}</CompactCell>
									<CompactCell>{t.controlledStorage.colVolume}</CompactCell>
									<CompactCell>{t.controlledStorage.colRoot}</CompactCell>
									<CompactCell>{t.controlledStorage.colDescription}</CompactCell>
									<CompactCell align="right">{t.controlledStorage.colConnected}</CompactCell>
									<CompactCell align="right">{t.controlledStorage.colOccupied}</CompactCell>
									<CompactCell align="right">{t.controlledStorage.colNeeded}</CompactCell>
									<CompactCell />
								</TableRow>
							</TableHead>
							<TableBody>
								{storages.length === 0
									? (
										<TableRow>
											<CompactCell colSpan={8}>{t.controlledStorage.empty}</CompactCell>
										</TableRow>
									)
									: storages.map((storage) => (
										<TableRow key={storage.id} hover>
											<CompactCell>{storage.name}</CompactCell>
											<CompactCell title={storage.volume_uuid}>
												{volumeNames.get(storage.volume_uuid) ?? storage.volume_uuid}
											</CompactCell>
											<CompactCell>{storage.root_path}</CompactCell>
											<CompactCell>{storage.description || '—'}</CompactCell>
											<CompactCell align="right">{storage.connected_afile_count}</CompactCell>
											<CompactCell align="right">{formatBytes(storage.synchronized_bytes)}</CompactCell>
											<CompactCell align="right">{formatBytes(storage.needed_bytes)}</CompactCell>
											<CompactCell>
												<Box display="flex" gap={0.5} flexWrap="wrap" justifyContent="flex-end">
													<Button size="small" onClick={() => openCreate(storage)}>{t.controlledStorage.clone}</Button>
													<Button size="small" onClick={() => void beginSync(storage, false)}>{t.controlledStorage.sync}</Button>
													<Button size="small" onClick={() => void beginSync(storage, true)}>{t.controlledStorage.checkSync}</Button>
													<Button size="small" onClick={() => void beginClean(storage)}>{t.controlledStorage.clean}</Button>
													<Button size="small" color="error" onClick={() => setPendingDelete(storage)}>{t.controlledStorage.delete}</Button>
												</Box>
											</CompactCell>
										</TableRow>
									))}
							</TableBody>
						</VolumesTable>
					</VolumesTableContainer>
				</Section>
			)}

			<Dialog open={storageDraft != null} onClose={busy ? undefined : () => setStorageDraft(null)} fullWidth maxWidth="sm">
				<DialogTitle>
					{storageDraft?.sourceId ? t.controlledStorage.cloneTitle : t.controlledStorage.createTitle}
				</DialogTitle>
				<DialogContent>
					<Box display="flex" flexDirection="column" gap={1.5} pt={0.5}>
						<TextField
							size="small"
							label={t.controlledStorage.name}
							value={storageDraft?.name ?? ''}
							onChange={(event) => setStorageDraft((draft) => draft && { ...draft, name: event.target.value })}
							autoFocus
						/>
						<TextField
							select
							size="small"
							label={t.controlledStorage.volume}
							value={storageDraft?.volumeUuid ?? ''}
							onChange={(event) => setStorageDraft((draft) => draft && { ...draft, volumeUuid: event.target.value })}
						>
							{[...rows].sort((a, b) => Number(b.is_online) - Number(a.is_online)).map((volume) => (
								<MenuItem key={volume.volume_uuid} value={volume.volume_uuid}>
									{volume.label || volume.volume_uuid}{volume.is_online ? ` · ${t.volumes.online}` : ` · ${t.volumes.offline}`}
								</MenuItem>
							))}
						</TextField>
						<TextField
							size="small"
							label={t.controlledStorage.rootPath}
							value={storageDraft?.rootPath ?? ''}
							onChange={(event) => setStorageDraft((draft) => draft && { ...draft, rootPath: event.target.value })}
							slotProps={{
								input: {
									endAdornment: (
										<InputAdornment position="end">
											<Button
												size="small"
												startIcon={<FolderOpenOutlined />}
												onClick={() => void pickScanDirectory().then((path) => {
													if (path) setStorageDraft((draft) => draft && { ...draft, rootPath: path })
												})}
											>
												{t.controlledStorage.browse}
											</Button>
										</InputAdornment>
									),
								},
							}}
						/>
						<TextField
							size="small"
							label={t.controlledStorage.description}
							value={storageDraft?.description ?? ''}
							onChange={(event) => setStorageDraft((draft) => draft && { ...draft, description: event.target.value })}
							multiline
							minRows={2}
						/>
					</Box>
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setStorageDraft(null)} disabled={busy}>{t.controlledStorage.cancel}</Button>
					<Button
						variant="contained"
						disabled={busy || !storageDraft?.name.trim() || !storageDraft.volumeUuid || !storageDraft.rootPath.trim()}
						onClick={() => void submitStorage()}
					>
						{storageDraft?.sourceId ? t.controlledStorage.clone : t.controlledStorage.save}
					</Button>
				</DialogActions>
			</Dialog>

			<Dialog open={syncState != null} onClose={busy ? undefined : () => setSyncState(null)} fullWidth maxWidth="sm">
				<DialogTitle>{t.controlledStorage.syncTitle}</DialogTitle>
				<DialogContent>
					{syncState && (
						<Box display="flex" flexDirection="column" gap={1}>
							<Alert severity={syncState.precheck.problems.length > 0 ? 'warning' : 'info'}>
								{t.controlledStorage.syncSummary(
									syncState.precheck.ok_count,
									syncState.precheck.to_copy_count,
									formatBytes(syncState.precheck.to_copy_bytes),
									syncState.precheck.problems.length,
								)}
							</Alert>
							{syncState.precheck.problems.map((problem) => (
								<Typography key={`${problem.afile_uuid}:${problem.path}`} variant="caption">
									{t.controlledStorage.syncProblem(problem.status, problem.path)}
								</Typography>
							))}
						</Box>
					)}
				</DialogContent>
				<DialogActions>
					<Button onClick={() => setSyncState(null)} disabled={busy}>{t.controlledStorage.cancel}</Button>
					<Button variant="outlined" disabled={busy} onClick={() => void executeSync('skip_all')}>
						{t.controlledStorage.skipAll}
					</Button>
					<Button variant="contained" disabled={busy} onClick={() => void executeSync('replace_all')}>
						{t.controlledStorage.replaceAll}
					</Button>
				</DialogActions>
			</Dialog>

			<ConfirmDialog
				open={nonEmptyPath != null}
				title={t.controlledStorage.nonEmptyTitle}
				message={t.controlledStorage.nonEmptyMessage(nonEmptyPath ?? '')}
				confirmText={t.controlledStorage.continue}
				cancelText={t.controlledStorage.cancel}
				loading={busy}
				onClose={() => setNonEmptyPath(null)}
				onConfirm={() => void submitStorage(true)}
			/>
			<ConfirmDialog
				open={pendingClean != null}
				title={t.controlledStorage.cleanTitle}
				message={t.controlledStorage.cleanMessage(pendingClean?.paths.length ?? 0)}
				confirmText={t.controlledStorage.clean}
				cancelText={t.controlledStorage.cancel}
				confirmColor="warning"
				loading={busy}
				onClose={() => setPendingClean(null)}
				onConfirm={confirmClean}
			/>
			<ConfirmDialog
				open={pendingDelete != null}
				title={t.controlledStorage.deleteTitle}
				message={t.controlledStorage.deleteMessage}
				confirmText={t.controlledStorage.deleteConfirm}
				cancelText={t.controlledStorage.cancel}
				confirmColor="error"
				loading={busy}
				onClose={() => setPendingDelete(null)}
				onConfirm={confirmDelete}
			/>
		</Root>
	)
}
