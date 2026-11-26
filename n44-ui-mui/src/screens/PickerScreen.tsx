import AddOutlined from '@mui/icons-material/AddOutlined'
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined'
import RefreshOutlined from '@mui/icons-material/RefreshOutlined'
import { Alert, Box, Button, CircularProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'
import { createDatabase, type DbListEntry, formatBytes, formatUnix, listRecentDatabases, openDatabase, pickCreateSqlite, pickOpenSqlite, type UiKit, useI18n } from 'n44-ui-core'
import { useCallback, useEffect, useState } from 'react'
import { ScreenContent } from '../components/layout'
import { LocaleSwitcher } from '../components/LocaleSwitcher'
import { UiKitSwitcher } from '../components/UiKitSwitcher'

const Header = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'flex-start',
	justifyContent: 'space-between',
	gap: theme.spacing(4),
}))

const Switchers = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	alignItems: 'flex-end',
	gap: theme.spacing(2),
}))

const Actions = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	gap: theme.spacing(2),
}))

const Loading = styled(Box)(({ theme }) => ({
	display: 'flex',
	justifyContent: 'center',
	padding: theme.spacing(8),
}))

const DatabaseTable = styled(TableContainer)(({ theme }) => ({
	flex: 1,
	minHeight: 0,
	overflow: 'auto',
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
	backgroundColor: theme.palette.background.paper,
}))

const PathCell = styled(TableCell)({
	maxWidth: 320,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
})

const DatabaseRow = styled(TableRow, {
	shouldForwardProp: (prop) => prop !== 'available',
})<{ available: boolean }>(({ available }) => ({
	cursor: available ? 'pointer' : 'default',
	opacity: available ? 1 : 0.55,
}))

type Props = {
	uiKit: UiKit
	onUiKitChange: (kit: UiKit) => void
	onOpened: (entry: DbListEntry) => void
}

export function PickerScreen({ uiKit, onUiKitChange, onOpened }: Props) {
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
		<ScreenContent>
			<Header>
				<Box>
					<Typography variant="h4" component="h1">
						{t.app.name}
					</Typography>
					<Typography color="text.secondary">{t.picker.subtitle}</Typography>
				</Box>
				<Switchers>
					<UiKitSwitcher value={uiKit} onChange={onUiKitChange} />
					<LocaleSwitcher value={locale} onChange={setLocale} />
				</Switchers>
			</Header>

			<Actions>
				<Button startIcon={<FolderOpenOutlined />} variant="contained" disabled={busy} onClick={() => void onOpenFile()}>
					{t.picker.open}
				</Button>
				<Button startIcon={<AddOutlined />} variant="outlined" disabled={busy} onClick={() => void onCreate()}>
					{t.picker.createEmpty}
				</Button>
				<Button startIcon={<RefreshOutlined />} variant="text" disabled={busy || loading} onClick={() => void refresh()}>
					{t.picker.refreshList}
				</Button>
			</Actions>

			{error && <Alert severity="error">{error}</Alert>}

			{loading
				? (
					<Loading>
						<CircularProgress size={28} />
					</Loading>
				)
				: (
					<DatabaseTable>
						<Table size="small" aria-label={t.picker.tableAria}>
							<TableHead>
								<TableRow>
									<TableCell>{t.picker.colName}</TableCell>
									<TableCell>{t.picker.colPath}</TableCell>
									<TableCell>{t.picker.colModified}</TableCell>
									<TableCell>{t.picker.colSize}</TableCell>
									<TableCell>{t.picker.colAFile}</TableCell>
									<TableCell>{t.picker.colInstances}</TableCell>
								</TableRow>
							</TableHead>
							<TableBody>
								{rows.length === 0
									? (
										<TableRow>
											<TableCell colSpan={6}>{t.picker.empty}</TableCell>
										</TableRow>
									)
									: (
										rows.map((row) => (
											<DatabaseRow
												key={row.path}
												available={row.exists}
												hover={row.exists}
												onClick={() => {
													if (row.exists) void openPath(row.path)
												}}
											>
												<TableCell>{row.file_name}</TableCell>
												<PathCell title={row.path}>{row.path}</PathCell>
												<TableCell>{formatUnix(row.mtime_unix)}</TableCell>
												<TableCell>{formatBytes(row.size_bytes)}</TableCell>
												<TableCell>{row.stats?.afile_count ?? t.common.emDash}</TableCell>
												<TableCell>{row.stats?.instance_count ?? t.common.emDash}</TableCell>
											</DatabaseRow>
										))
									)}
							</TableBody>
						</Table>
					</DatabaseTable>
				)}
		</ScreenContent>
	)
}
