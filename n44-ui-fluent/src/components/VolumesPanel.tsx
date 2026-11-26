import {
	Button,
	Checkbox,
	Input,
	makeStyles,
	MessageBar,
	MessageBarBody,
	Spinner,
	Table,
	TableBody,
	TableCell,
	TableCellLayout,
	TableHeader,
	TableHeaderCell,
	TableRow,
	Text,
	tokens,
	Tooltip,
} from '@fluentui/react-components'
import { useEffect, useState } from 'react'
import {
	formatUnix,
	getVolumes,
	refreshVolumesOnline,
	updateVolumeLabel,
	updateVolumePreviewPriority,
	type VolumeDto,
	useI18n,
} from 'n44-ui-core'

const useStyles = makeStyles({
	root: {
		height: '100%',
		display: 'flex',
		flexDirection: 'column',
		gap: '10px',
		padding: '12px 14px',
		backgroundColor: tokens.colorNeutralBackground1,
	},
	table: {
		flex: 1,
		minHeight: 0,
		overflow: 'auto',
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
	},
	tableEl: {
		tableLayout: 'auto',
		width: '100%',
	},
	colName: {
		width: '32%',
		minWidth: '220px',
	},
	colId: {
		width: '36%',
		minWidth: '240px',
	},
	colFit: {
		width: '1%',
		whiteSpace: 'nowrap',
	},
	nameCell: {
		display: 'flex',
		alignItems: 'center',
		gap: '6px',
		minWidth: 0,
	},
	nameInput: {
		flex: 1,
		minWidth: 0,
	},
	idCell: {
		display: 'flex',
		alignItems: 'center',
		gap: '8px',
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
	idText: {
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
	},
})

type Props = {
	onClose: () => void
	onChanged?: () => void
}

export function VolumesPanel({ onClose, onChanged }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const [rows, setRows] = useState<VolumeDto[]>([])
	const [loading, setLoading] = useState(true)
	const [refreshingOnline, setRefreshingOnline] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [info, setInfo] = useState<string | null>(null)
	const [drafts, setDrafts] = useState<Record<string, string>>({})

	const refresh = async () => {
		setLoading(true)
		setError(null)
		try {
			const list = await getVolumes()
			setRows(list)
			const d: Record<string, string> = {}
			for (const v of list) d[v.volume_uuid] = v.label ?? ''
			setDrafts(d)
		} catch (e) {
			setError(String(e))
		} finally {
			setLoading(false)
		}
	}

	useEffect(() => {
		void refresh()
	}, [])

	const saveLabel = async (volumeUuid: string) => {
		const label = drafts[volumeUuid]?.trim() || null
		await updateVolumeLabel(volumeUuid, label)
		await refresh()
		onChanged?.()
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

	return (
		<div className={styles.root}>
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
				<Text weight="semibold" size={400}>
					{t.volumes.title}
				</Text>
				<div style={{ display: 'flex', gap: 8 }}>
					<Button size="small" appearance="primary" disabled={refreshingOnline} onClick={() => void onRefreshOnline()}>
						{t.volumes.refreshOnline}
					</Button>
					<Button size="small" onClick={() => void refresh()}>
						{t.volumes.refreshList}
					</Button>
					<Button size="small" appearance="secondary" onClick={onClose}>
						{t.volumes.close}
					</Button>
				</div>
			</div>
			<Text size={200}>{t.volumes.description}</Text>
			{error && (
				<MessageBar intent="error">
					<MessageBarBody>{error}</MessageBarBody>
				</MessageBar>
			)}
			{info && (
				<MessageBar intent="success">
					<MessageBarBody>{info}</MessageBarBody>
				</MessageBar>
			)}
			{loading
				? <Spinner label={t.volumes.loading} />
				: (
					<div className={styles.table}>
						<Table size="small" className={styles.tableEl}>
							<TableHeader>
								<TableRow>
									<TableHeaderCell className={styles.colName}>{t.volumes.colName}</TableHeaderCell>
									<TableHeaderCell className={styles.colId}>{t.volumes.colUuid}</TableHeaderCell>
									<TableHeaderCell className={styles.colFit}>{t.volumes.colFs}</TableHeaderCell>
									<TableHeaderCell className={styles.colFit}>{t.volumes.colInstances}</TableHeaderCell>
									<TableHeaderCell className={styles.colFit}>{t.volumes.colMounted}</TableHeaderCell>
									<TableHeaderCell className={styles.colFit} />
								</TableRow>
							</TableHeader>
							<TableBody>
								{rows.length === 0
									? (
										<TableRow>
											<TableCell colSpan={6}>
												<TableCellLayout>{t.volumes.empty}</TableCellLayout>
											</TableCell>
										</TableRow>
									)
									: (
										rows.map((v) => (
											<TableRow key={v.volume_uuid}>
												<TableCell className={styles.colName}>
													<div className={styles.nameCell}>
														<Tooltip
															content={t.volumes.priorityTooltip}
															relationship="label"
														>
															<Checkbox
																checked={v.preview_priority}
																onChange={(_, d) =>
																	void togglePriority(v.volume_uuid, !!d.checked)}
																aria-label={t.volumes.priorityAria}
															/>
														</Tooltip>
														<Input
															className={styles.nameInput}
															size="small"
															value={drafts[v.volume_uuid] ?? ''}
															onChange={(_, d) =>
																setDrafts((prev) => ({
																	...prev,
																	[v.volume_uuid]: d.value,
																}))}
														/>
													</div>
												</TableCell>
												<TableCell className={styles.colId}>
													<div className={styles.idCell}>
														<Tooltip
															content={v.is_online ? t.volumes.online : t.volumes.offline}
															relationship="label"
														>
															<span
																className={`${styles.dot} ${
																	v.is_online ? styles.dotOnline : styles.dotOffline
																}`}
																aria-label={v.is_online ? t.volumes.online : t.volumes.offline}
															/>
														</Tooltip>
														<span className={styles.idText} title={v.volume_uuid}>
															{v.volume_uuid}
														</span>
													</div>
												</TableCell>
												<TableCell className={styles.colFit}>{v.fs_type}</TableCell>
												<TableCell className={styles.colFit}>{v.instance_count}</TableCell>
												<TableCell className={styles.colFit}>
													{formatUnix(v.last_mounted_at)}
												</TableCell>
												<TableCell className={styles.colFit}>
													<Button size="small" onClick={() => void saveLabel(v.volume_uuid)}>
														{t.volumes.save}
													</Button>
												</TableCell>
											</TableRow>
										))
									)}
							</TableBody>
						</Table>
					</div>
				)}
		</div>
	)
}
