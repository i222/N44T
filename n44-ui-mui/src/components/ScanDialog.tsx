import DriveFolderUploadOutlined from '@mui/icons-material/DriveFolderUploadOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import {
	Alert,
	Box,
	Button,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	InputAdornment,
	LinearProgress,
	TextField,
	Typography,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import {
	cancelScan,
	onScanError,
	onScanFinished,
	onScanProgress,
	pickScanDirectory,
	type ScanProgress,
	skipScanFile,
	startScan,
	useI18n,
} from 'n44-ui-core'
import { useEffect, useState } from 'react'

const FormStack = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.5),
	paddingTop: theme.spacing(0.5),
}))

const ProgressDetails = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(0.5),
	color: theme.palette.text.secondary,
}))

const CurrentPath = styled(Typography)({
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
})

const StatsList = styled(Box)(({ theme }) => ({
	display: 'grid',
	gridTemplateColumns: '1fr auto',
	columnGap: theme.spacing(3),
	rowGap: theme.spacing(1),
	marginTop: theme.spacing(1),
}))

const StatLabel = styled(Typography)(({ theme }) => ({
	color: theme.palette.text.secondary,
}))

const StatValue = styled(Typography)({
	fontVariantNumeric: 'tabular-nums',
	fontWeight: 600,
	textAlign: 'right',
})

const FullWidthActions = styled(DialogActions)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: theme.spacing(1),
	padding: theme.spacing(1, 3, 2),
}))

const RightActions = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(1),
	marginLeft: 'auto',
}))

type Phase = 'form' | 'running' | 'done' | 'cancelled'

type Props = {
	open: boolean
	onClose: () => void
	onCompleted: () => void
	/** Returns true if import finished successfully (caller should close). */
	onImportJsonl: () => Promise<boolean>
}

export function ScanDialog({ open, onClose, onCompleted, onImportJsonl }: Props) {
	const { t } = useI18n()
	const [root, setRoot] = useState('')
	const [phase, setPhase] = useState<Phase>('form')
	const [importing, setImporting] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [progress, setProgress] = useState<ScanProgress | null>(null)

	useEffect(() => {
		if (!open) return
		let cancelled = false
		const unsubs: Array<() => void> = []

		void (async () => {
			const progressUnsub = await onScanProgress((nextProgress) => {
				if (cancelled) return
				setProgress(nextProgress)
				if (nextProgress.status === 'cancelled') {
					setPhase('cancelled')
					onCompleted()
				} else if (nextProgress.status === 'done') {
					setPhase('done')
				}
			})
			if (cancelled) progressUnsub()
			else unsubs.push(progressUnsub)

			const finishedUnsub = await onScanFinished((nextProgress) => {
				if (cancelled) return
				setProgress(nextProgress)
				setPhase('done')
				onCompleted()
			})
			if (cancelled) finishedUnsub()
			else unsubs.push(finishedUnsub)

			const errorUnsub = await onScanError((message) => {
				if (cancelled) return
				setError(message)
				setPhase('form')
			})
			if (cancelled) errorUnsub()
			else unsubs.push(errorUnsub)
		})()

		return () => {
			cancelled = true
			for (const unsubscribe of unsubs) unsubscribe()
		}
	}, [open, onCompleted])

	useEffect(() => {
		if (open) return
		setPhase('form')
		setImporting(false)
		setError(null)
		setProgress(null)
	}, [open])

	const pickRoot = async () => {
		const directory = await pickScanDirectory()
		if (directory) setRoot(directory)
	}

	const start = async () => {
		if (!root.trim()) {
			setError(t.scan.pickRootError)
			return
		}
		setError(null)
		setProgress(null)
		setPhase('running')
		try {
			await startScan(root.trim())
		} catch (e) {
			setError(String(e))
			setPhase('form')
		}
	}

	const onCancel = async () => {
		try {
			await cancelScan()
		} catch (e) {
			setError(String(e))
		}
	}

	const onSkip = async () => {
		try {
			await skipScanFile()
		} catch (e) {
			setError(String(e))
		}
	}

	const onImport = async () => {
		setError(null)
		setImporting(true)
		try {
			const done = await onImportJsonl()
			if (done) onClose()
		} catch (e) {
			setError(String(e))
		} finally {
			setImporting(false)
		}
	}

	const scanAgain = () => {
		setError(null)
		setProgress(null)
		setPhase('form')
	}

	const close = () => {
		if (phase === 'running' || importing) return
		onClose()
	}

	const busy = phase === 'running' || importing
	const showingResult = phase === 'done' || phase === 'cancelled'
	const stats = progress?.stats

	return (
		<Dialog open={open} onClose={close} disableEscapeKeyDown={busy} fullWidth maxWidth="sm">
			<DialogTitle>
				{phase === 'done' ? t.scan.doneTitle : phase === 'cancelled' ? t.scan.cancelledTitle : t.scan.title}
			</DialogTitle>
			<DialogContent>
				{showingResult
					? (
						<Box>
							{phase === 'cancelled'
								? (
									<Typography variant="body2" color="text.secondary">
										{t.scan.cancelled}
									</Typography>
								)
								: null}
							<StatsList>
								<StatLabel variant="body2">{t.scan.statProcessed}</StatLabel>
								<StatValue variant="body2">{progress?.processed ?? 0}</StatValue>
								<StatLabel variant="body2">{t.scan.statAfiles}</StatLabel>
								<StatValue variant="body2">{stats?.afiles_created ?? 0}</StatValue>
								<StatLabel variant="body2">{t.scan.statInstances}</StatLabel>
								<StatValue variant="body2">{stats?.instances_created ?? 0}</StatValue>
								{(progress?.skipped_walk ?? 0) > 0
									? (
										<>
											<StatLabel variant="body2">{t.scan.statSkippedWalk}</StatLabel>
											<StatValue variant="body2">{progress?.skipped_walk ?? 0}</StatValue>
										</>
									)
									: null}
								{(progress?.skipped_user ?? 0) > 0
									? (
										<>
											<StatLabel variant="body2">{t.scan.statSkippedUser}</StatLabel>
											<StatValue variant="body2">{progress?.skipped_user ?? 0}</StatValue>
										</>
									)
									: null}
								{(stats?.instances_skipped ?? 0) > 0
									? (
										<>
											<StatLabel variant="body2">{t.scan.statInstancesSkipped}</StatLabel>
											<StatValue variant="body2">{stats?.instances_skipped ?? 0}</StatValue>
										</>
									)
									: null}
							</StatsList>
						</Box>
					)
					: (
						<FormStack>
							{error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
							<TextField
								size="small"
								label={t.scan.rootLabel}
								value={root}
								onChange={(event) => setRoot(event.target.value)}
								disabled={busy}
								placeholder={t.scan.rootPlaceholder}
								fullWidth
								slotProps={{
									input: {
										endAdornment: (
											<InputAdornment position="end">
												<Button
													startIcon={<FolderOpenOutlined />}
													size="small"
													disabled={busy}
													onClick={() => void pickRoot()}
													sx={{ mr: -0.5 }}
												>
													{t.scan.pick}
												</Button>
											</InputAdornment>
										),
									},
								}}
							/>
							<Typography variant="caption" color="text.secondary">
								{t.scan.rulesHint}
							</Typography>

							{phase === 'running'
								? (
									<ProgressDetails>
										<LinearProgress />
										<Typography variant="caption">
											{t.scan.processed(progress?.processed ?? 0)}
											{progress?.skipped_walk ? ` · ${t.scan.skippedWalk(progress.skipped_walk)}` : ''}
											{progress?.skipped_user ? ` · ${t.scan.skippedUser(progress.skipped_user)}` : ''}
											{progress?.stats
												? ` · ${t.scan.statsLine(progress.stats.afiles_created, progress.stats.instances_created)}`
												: ''}
										</Typography>
										{progress?.current_path
											? (
												<CurrentPath variant="caption" title={progress.current_path}>
													{progress.current_path}
												</CurrentPath>
											)
											: null}
									</ProgressDetails>
								)
								: null}
						</FormStack>
					)}
			</DialogContent>

			{showingResult
				? (
					<DialogActions sx={{ px: 3, pb: 2 }}>
						<Button size="small" variant="outlined" onClick={close}>
							{t.scan.close}
						</Button>
						<Button size="small" variant="contained" onClick={scanAgain}>
							{t.scan.scanAgain}
						</Button>
					</DialogActions>
				)
				: (
					<FullWidthActions>
						<Button
							startIcon={<DriveFolderUploadOutlined />}
							size="small"
							variant="outlined"
							disabled={busy}
							onClick={() => void onImport()}
						>
							{t.scan.importJsonl}
						</Button>
						<RightActions>
							{phase === 'running'
								? (
									<>
										<Button size="small" variant="outlined" onClick={() => void onSkip()}>
											{t.scan.skip}
										</Button>
										<Button size="small" variant="outlined" color="inherit" onClick={() => void onCancel()}>
											{t.scan.cancel}
										</Button>
									</>
								)
								: (
									<>
										<Button size="small" variant="outlined" disabled={importing} onClick={close}>
											{t.scan.close}
										</Button>
										<Button size="small" variant="contained" disabled={busy} onClick={() => void start()}>
											{t.scan.start}
										</Button>
									</>
								)}
						</RightActions>
					</FullWidthActions>
				)}
		</Dialog>
	)
}
