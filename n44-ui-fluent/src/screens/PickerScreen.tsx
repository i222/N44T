import {
	Button,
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
	Title1,
	tokens,
} from '@fluentui/react-components'
import { AddRegular, FolderOpenRegular } from '@fluentui/react-icons'
import {
	createDatabase,
	type DbListEntry,
	formatBytes,
	formatUnix,
	listRecentDatabases,
	openDatabase,
	pickCreateSqlite,
	pickOpenSqlite,
	type UiKit,
	useI18n,
} from 'n44-ui-core'
import { useCallback, useEffect, useState } from 'react'
import { LocaleSwitcher } from '../components/LocaleSwitcher'
import { UiKitSwitcher } from '../components/UiKitSwitcher'

const useStyles = makeStyles({
	root: {
		height: '100%',
		display: 'flex',
		flexDirection: 'column',
		padding: '24px 28px',
		gap: '16px',
		maxWidth: '960px',
		margin: '0 auto',
	},
	header: {
		display: 'flex',
		alignItems: 'flex-start',
		justifyContent: 'space-between',
		gap: '16px',
	},
	switchers: {
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'flex-end',
		gap: '8px',
	},
	actions: {
		display: 'flex',
		gap: '8px',
		flexWrap: 'wrap',
	},
	tableWrap: {
		flex: 1,
		minHeight: 0,
		overflow: 'auto',
		backgroundColor: tokens.colorNeutralBackground1,
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
	},
})

type Props = {
	uiKit: UiKit
	onUiKitChange: (kit: UiKit) => void
	onOpened: (entry: DbListEntry) => void
}

export function PickerScreen({ uiKit, onUiKitChange, onOpened }: Props) {
	const styles = useStyles()
	const { t, locale, setLocale } = useI18n()
	const [rows, setRows] = useState<DbListEntry[]>([])
	const [loading, setLoading] = useState(true)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const refresh = useCallback(async () => {
		setLoading(true)
		setError(null)
		try {
			setRows(await listRecentDatabases())
		} catch (e) {
			setError(String(e))
		} finally {
			setLoading(false)
		}
	}, [])

	useEffect(() => {
		void refresh()
	}, [refresh])

	const openPath = async (path: string) => {
		setBusy(true)
		setError(null)
		try {
			const entry = await openDatabase(path)
			onOpened(entry)
		} catch (e) {
			setError(String(e))
		} finally {
			setBusy(false)
		}
	}

	const onOpenFile = async () => {
		const path = await pickOpenSqlite()
		if (path) await openPath(path)
	}

	const onCreate = async () => {
		const path = await pickCreateSqlite()
		if (!path) return
		setBusy(true)
		setError(null)
		try {
			const entry = await createDatabase(path.endsWith('.sqlite') ? path : `${path}.sqlite`)
			onOpened(entry)
		} catch (e) {
			setError(String(e))
		} finally {
			setBusy(false)
		}
	}

	return (
		<div className={styles.root}>
			<div className={styles.header}>
				<div>
					<Title1>{t.app.name}</Title1>
					<Text>{t.picker.subtitle}</Text>
				</div>
				<div className={styles.switchers}>
					<UiKitSwitcher value={uiKit} onChange={onUiKitChange} />
					<LocaleSwitcher value={locale} onChange={setLocale} />
				</div>
			</div>

			<div className={styles.actions}>
				<Button appearance="primary" icon={<FolderOpenRegular />} disabled={busy} onClick={() => void onOpenFile()}>
					{t.picker.open}
				</Button>
				<Button appearance="secondary" icon={<AddRegular />} disabled={busy} onClick={() => void onCreate()}>
					{t.picker.createEmpty}
				</Button>
				<Button appearance="subtle" disabled={busy || loading} onClick={() => void refresh()}>
					{t.picker.refreshList}
				</Button>
			</div>

			{error && (
				<MessageBar intent="error">
					<MessageBarBody>{error}</MessageBarBody>
				</MessageBar>
			)}

			{loading ? <Spinner label={t.picker.loading} /> : (
				<div className={styles.tableWrap}>
					<Table size="small" aria-label={t.picker.tableAria}>
						<TableHeader>
							<TableRow>
								<TableHeaderCell>{t.picker.colName}</TableHeaderCell>
								<TableHeaderCell>{t.picker.colPath}</TableHeaderCell>
								<TableHeaderCell>{t.picker.colModified}</TableHeaderCell>
								<TableHeaderCell>{t.picker.colSize}</TableHeaderCell>
								<TableHeaderCell>{t.picker.colAFile}</TableHeaderCell>
								<TableHeaderCell>{t.picker.colInstances}</TableHeaderCell>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.length === 0
								? (
									<TableRow>
										<TableCell colSpan={6}>
											<TableCellLayout>
												<Text>{t.picker.empty}</Text>
											</TableCellLayout>
										</TableCell>
									</TableRow>
								)
								: (
									rows.map((row) => (
										<TableRow
											key={row.path}
											onClick={() => {
												if (row.exists) void openPath(row.path)
											}}
											style={{ cursor: row.exists ? 'pointer' : 'default', opacity: row.exists ? 1 : 0.55 }}
										>
											<TableCell>
												<TableCellLayout>{row.file_name}</TableCellLayout>
											</TableCell>
											<TableCell>
												<TableCellLayout truncate>{row.path}</TableCellLayout>
											</TableCell>
											<TableCell>
												<TableCellLayout>{formatUnix(row.mtime_unix)}</TableCellLayout>
											</TableCell>
											<TableCell>
												<TableCellLayout>{formatBytes(row.size_bytes)}</TableCellLayout>
											</TableCell>
											<TableCell>
												<TableCellLayout>{row.stats?.afile_count ?? t.common.emDash}</TableCellLayout>
											</TableCell>
											<TableCell>
												<TableCellLayout>{row.stats?.instance_count ?? t.common.emDash}</TableCellLayout>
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
