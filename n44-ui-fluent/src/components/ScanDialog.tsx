import {
	Button,
	Dialog,
	DialogActions,
	DialogBody,
	DialogContent,
	DialogSurface,
	DialogTitle,
	Field,
	Input,
	makeStyles,
	MessageBar,
	MessageBarBody,
	ProgressBar,
	Text,
	tokens,
} from '@fluentui/react-components'
import { ArrowImportRegular } from '@fluentui/react-icons'
import { useEffect, useState } from 'react'
import {
	cancelScan,
	onScanError,
	onScanFinished,
	onScanProgress,
	pickScanDirectory,
	skipScanFile,
	type ScanProgress,
	startScan,
	useI18n,
} from 'n44-ui-core'

const useStyles = makeStyles({
	pathRow: {
		display: 'flex',
		gap: '8px',
		alignItems: 'flex-end',
	},
	pathInput: {
		flex: 1,
	},
	meta: {
		display: 'flex',
		flexDirection: 'column',
		gap: '4px',
		marginTop: '8px',
		color: tokens.colorNeutralForeground3,
		fontSize: '13px',
	},
	current: {
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		maxWidth: '480px',
	},
	actions: {
		display: 'flex',
		flex: '1 1 auto',
		width: '100%',
		minWidth: '100%',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: '8px',
		boxSizing: 'border-box',
	},
	actionsRight: {
		display: 'flex',
		alignItems: 'center',
		gap: '8px',
	},
})

type Props = {
	open: boolean
	onClose: () => void
	onCompleted: () => void
	/** Returns true if import finished successfully (caller should close). */
	onImportJsonl: () => Promise<boolean>
}

export function ScanDialog({ open, onClose, onCompleted, onImportJsonl }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const [root, setRoot] = useState('')
	const [running, setRunning] = useState(false)
	const [importing, setImporting] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [progress, setProgress] = useState<ScanProgress | null>(null)

	useEffect(() => {
		if (!open) return
		let cancelled = false
		const unsubs: Array<() => void> = []

		void (async () => {
			unsubs.push(
				await onScanProgress((p) => {
					if (cancelled) return
					setProgress(p)
					if (p.status === 'cancelled') {
						setRunning(false)
						onCompleted()
					} else if (p.status === 'done') {
						setRunning(false)
					}
				}),
			)
			unsubs.push(
				await onScanFinished((p) => {
					if (cancelled) return
					setProgress(p)
					setRunning(false)
					onCompleted()
				}),
			)
			unsubs.push(
				await onScanError((msg) => {
					if (cancelled) return
					setError(msg)
					setRunning(false)
				}),
			)
		})()

		return () => {
			cancelled = true
			for (const u of unsubs) u()
		}
	}, [open, onCompleted])

	const pickRoot = async () => {
		const dir = await pickScanDirectory()
		if (dir) setRoot(dir)
	}

	const start = async () => {
		if (!root.trim()) {
			setError(t.scan.pickRootError)
			return
		}
		setError(null)
		setProgress(null)
		setRunning(true)
		try {
			await startScan(root.trim())
		} catch (e) {
			setError(String(e))
			setRunning(false)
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

	const close = () => {
		if (running || importing) return
		onClose()
	}

	const busy = running || importing

	return (
		<Dialog open={open} onOpenChange={(_, d) => !d.open && close()}>
			<DialogSurface>
				<DialogBody>
					<DialogTitle>{t.scan.title}</DialogTitle>
					<DialogContent>
						{error && (
							<MessageBar intent="error" style={{ marginBottom: 8 }}>
								<MessageBarBody>{error}</MessageBarBody>
							</MessageBar>
						)}
						<div className={styles.pathRow}>
							<Field label={t.scan.rootLabel} className={styles.pathInput}>
								<Input
									value={root}
									onChange={(_, d) => setRoot(d.value)}
									disabled={busy}
									placeholder={t.scan.rootPlaceholder}
								/>
							</Field>
							<Button disabled={busy} onClick={() => void pickRoot()}>
								{t.scan.pick}
							</Button>
						</div>
						<Text size={200} style={{ marginTop: 8, display: 'block' }}>
							{t.scan.rulesHint}
						</Text>
						{running || progress
							? (
								<div className={styles.meta}>
									<ProgressBar thickness="medium" />
									<Text size={200}>
										{t.scan.processed(progress?.processed ?? 0)}
										{progress?.skipped_walk
											? ` · ${t.scan.skippedWalk(progress.skipped_walk)}`
											: ''}
										{progress?.skipped_user
											? ` · ${t.scan.skippedUser(progress.skipped_user)}`
											: ''}
										{progress?.stats
											? ` · ${t.scan.statsLine(progress.stats.afiles_created, progress.stats.instances_created)}`
											: ''}
									</Text>
									{progress?.current_path
										? (
											<Text size={200} className={styles.current} title={progress.current_path}>
												{progress.current_path}
											</Text>
										)
										: null}
									{progress?.status === 'cancelled' ? <Text size={200}>{t.scan.cancelled}</Text> : null}
								</div>
							)
							: null}
					</DialogContent>
					<DialogActions>
						<div className={styles.actions}>
							<Button
								appearance="secondary"
								icon={<ArrowImportRegular />}
								disabled={busy}
								onClick={() => void onImport()}
							>
								{t.scan.importJsonl}
							</Button>
							<div className={styles.actionsRight}>
								{running
									? (
										<>
											<Button appearance="secondary" onClick={() => void onSkip()}>
												{t.scan.skip}
											</Button>
											<Button appearance="secondary" onClick={() => void onCancel()}>
												{t.scan.cancel}
											</Button>
										</>
									)
									: (
										<Button appearance="secondary" disabled={importing} onClick={close}>
											{t.scan.close}
										</Button>
									)}
								<Button appearance="primary" disabled={busy} onClick={() => void start()}>
									{t.scan.start}
								</Button>
							</div>
						</div>
					</DialogActions>
				</DialogBody>
			</DialogSurface>
		</Dialog>
	)
}
