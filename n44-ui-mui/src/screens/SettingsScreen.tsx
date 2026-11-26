import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteOutline from '@mui/icons-material/DeleteOutline'
import { Alert, Box, Button, CircularProgress, IconButton, List, ListItemButton, ListItemText, Paper, Tooltip, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'
import {
	exportScannerSettings,
	getScannerSettings,
	importScannerSettings,
	METADATA_SECTIONS,
	pickSaveSettingsJsonFile,
	pickSettingsJsonFile,
	resetScannerSettings,
	ruleSummary,
	type ScannerSettings,
	setScannerSettings,
	settingsEqual,
	type StoredInfoRule,
} from 'n44-ui-core'
import { useI18n } from 'n44-ui-core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { FileSizeLimitField } from '../components/FileSizeLimitField'
import { InfoRuleEditor, InfoRulesGlobals } from '../components/InfoRuleEditor'
import { MetadataSectionEditor } from '../components/MetadataSectionEditor'
import { StringChipEditor } from '../components/StringChipEditor'
import { loadKnownDatetimeKeys, saveKnownDatetimeKeys } from '../lib/knownDatetimeKeys'
import { loadKnownInfoKeys, saveKnownInfoKeys } from '../lib/knownInfoKeys'
import { loadKnownTags, saveKnownTags } from '../lib/knownTags'
import {
	formatGroupBy,
	type GroupPreset,
	loadGroupPresets,
	removeGroupPreset,
	saveGroupPresets,
	type GroupSpecLabels,
} from '../lib/groupPresets'
import type { GroupField } from '../lib/groupTree'

const Root = styled('div')(({ theme }) => ({
	height: '100%',
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.5),
	padding: theme.spacing(3, 3.5),
	boxSizing: 'border-box',
	overflow: 'auto',
}))

const Header = styled('div')(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: theme.spacing(2),
	flexWrap: 'wrap',
}))

const Toolbar = styled('div')(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	gap: theme.spacing(1),
	alignItems: 'center',
}))

const SettingsCard = styled(Paper)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	padding: theme.spacing(1.5, 1.75),
}))

const RulesLayout = styled('div')(({ theme }) => ({
	display: 'grid',
	gridTemplateColumns: 'minmax(180px, 240px) minmax(0, 1fr)',
	gap: theme.spacing(1.5),
	minHeight: 280,
	[theme.breakpoints.down('md')]: {
		gridTemplateColumns: '1fr',
	},
}))

const RuleList = styled(Paper)(({ theme }) => ({
	overflow: 'auto',
	border: `1px solid ${theme.palette.divider}`,
}))

const FULL_HASH_THRESHOLD_MB = 100

type Props = {
	onBack: () => void
}

type ConfirmState =
	| { kind: 'revert' }
	| { kind: 'reset' }
	| { kind: 'import'; path: string }
	| null

function emptyRule(): StoredInfoRule {
	return {
		enabled: true,
		case_sensitive: false,
		path_any: [],
		file_name_any: [],
		extensions: [],
		media_types: [],
		set: { tags: [] },
	}
}

export function SettingsScreen({ onBack }: Props) {
	const { locale, t } = useI18n()
	const [baseline, setBaseline] = useState<ScannerSettings | null>(null)
	const [draft, setDraft] = useState<ScannerSettings | null>(null)
	const [knownInfoKeys, setKnownInfoKeys] = useState<string[]>(() => loadKnownInfoKeys())
	const [knownDatetimeKeys, setKnownDatetimeKeys] = useState<string[]>(() => loadKnownDatetimeKeys())
	const [knownTags, setKnownTags] = useState<string[]>(() => loadKnownTags())
	const [groupPresets, setGroupPresets] = useState<GroupPreset[]>(() => loadGroupPresets())
	const [loading, setLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle')
	const [saveError, setSaveError] = useState<string | null>(null)
	const [selectedRuleIndex, setSelectedRuleIndex] = useState(0)
	const [confirm, setConfirm] = useState<ConfirmState>(null)
	const [confirmBusy, setConfirmBusy] = useState(false)
	const loadedRef = useRef(false)

	const hasChanges = useMemo(
		() => !!(draft && baseline && !settingsEqual(draft, baseline)),
		[draft, baseline],
	)
	const groupSpecLabels: GroupSpecLabels = useMemo(() => {
		const field = (f: GroupField): string => {
			switch (f) {
				case 'media_type':
					return t.group.fieldType
				case 'mime_type':
					return t.group.fieldMime
				case 'extension':
					return t.group.fieldExt
				case 'created_at':
					return t.group.fieldCreated
				case 'modified_at':
					return t.group.fieldModified
				case 'exif_model':
					return t.group.fieldExifModel
				case 'tags':
					return t.group.fieldTags
			}
		}
		return {
			field,
			grainYear: t.group.grainYear,
			grainMonth: t.group.grainMonth,
			grainDay: t.group.grainDay,
			none: t.group.none,
		}
	}, [t])
	const sizeRangeInvalid = !!(
		draft?.ignore_larger_than_bytes != null
		&& draft.ignore_larger_than_bytes <= draft.ignore_smaller_than_bytes
	)

	const applySettings = useCallback((next: ScannerSettings) => {
		setBaseline(next)
		setDraft(next)
		setSelectedRuleIndex((idx) => Math.min(idx, Math.max(0, next.info_rules.rules.length - 1)))
	}, [])

	useEffect(() => {
		void (async () => {
			try {
				const settings = await getScannerSettings()
				applySettings(settings)
				loadedRef.current = true
			} catch (e) {
				setLoadError(String(e))
			} finally {
				setLoading(false)
			}
		})()
	}, [applySettings])

	useEffect(() => {
		if (!loadedRef.current || !draft || !baseline || !hasChanges || sizeRangeInvalid) return
		setSaveState('saving')
		const timer = window.setTimeout(() => {
			void setScannerSettings(draft)
				.then(() => {
					setSaveState('idle')
					setSaveError(null)
				})
				.catch((e) => {
					setSaveState('error')
					setSaveError(String(e))
				})
		}, 500)
		return () => window.clearTimeout(timer)
	}, [draft, baseline, hasChanges, sizeRangeInvalid])

	const updateDraft = (updater: (current: ScannerSettings) => ScannerSettings) => {
		setDraft((current) => (current ? updater(current) : current))
	}

	const handleConfirm = async () => {
		if (!confirm || !baseline) return
		setConfirmBusy(true)
		try {
			if (confirm.kind === 'revert' && draft) {
				applySettings(baseline)
				await setScannerSettings(baseline)
			} else if (confirm.kind === 'reset') {
				const defaults = await resetScannerSettings()
				applySettings(defaults)
			} else if (confirm.kind === 'import') {
				const imported = await importScannerSettings(confirm.path)
				applySettings(imported)
			}
			setConfirm(null)
		} catch (e) {
			setSaveError(String(e))
		} finally {
			setConfirmBusy(false)
		}
	}

	const confirmCopy = useMemo(() => {
		if (!confirm) return null
		if (confirm.kind === 'revert') {
			return {
				title: t.settings.revertTitle,
				message: t.settings.revertMessage,
				confirmText: t.settings.revertConfirm,
				confirmColor: 'warning' as const,
			}
		}
		if (confirm.kind === 'reset') {
			return {
				title: t.settings.resetTitle,
				message: t.settings.resetMessage,
				confirmText: t.settings.resetConfirm,
				confirmColor: 'error' as const,
			}
		}
		return {
			title: t.settings.importTitle,
			message: t.settings.importMessage,
			confirmText: t.settings.importConfirm,
			confirmColor: 'primary' as const,
		}
	}, [confirm, t.settings])

	if (loading) {
		return (
			<Root>
				<Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
					<CircularProgress size={20} />
					<Typography variant="body2">{t.settings.loading}</Typography>
				</Box>
			</Root>
		)
	}

	if (loadError || !draft || !baseline) {
		return (
			<Root>
				<Alert severity="error">{loadError ?? t.settings.loadFailed}</Alert>
				<Button onClick={onBack}>{t.settings.back}</Button>
			</Root>
		)
	}

	const rules = draft.info_rules.rules
	const selectedRule = rules[selectedRuleIndex]

	return (
		<Root>
			<Header>
				<Typography variant="h5" component="h1">
					{t.settings.title}
				</Typography>
				<Button size="small" variant="outlined" onClick={onBack}>
					{t.settings.back}
				</Button>
			</Header>

			{(saveError || saveState === 'error') && saveError ? <Alert severity="error">{saveError}</Alert> : null}
			{sizeRangeInvalid ? <Alert severity="error">{t.settings.fileSizeRangeInvalid}</Alert> : null}

			<Toolbar>
				<Button
					size="small"
					variant="outlined"
					onClick={async () => {
						const path = await pickSaveSettingsJsonFile()
						if (!path) return
						try {
							await exportScannerSettings(path)
						} catch (e) {
							setSaveError(String(e))
						}
					}}
				>
					{t.settings.export}
				</Button>
				<Button
					size="small"
					variant="outlined"
					onClick={async () => {
						const path = await pickSettingsJsonFile()
						if (!path) return
						setConfirm({ kind: 'import', path })
					}}
				>
					{t.settings.import}
				</Button>
				<Button size="small" variant="outlined" onClick={() => setConfirm({ kind: 'reset' })}>
					{t.settings.resetDefaults}
				</Button>
				<Button
					size="small"
					variant="outlined"
					disabled={!hasChanges}
					onClick={() => setConfirm({ kind: 'revert' })}
				>
					{t.settings.revertChanges}
				</Button>
				<Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
					{saveState === 'saving'
						? t.settings.saving
						: hasChanges
						? t.settings.modifiedSinceOpen
						: t.settings.saved}
				</Typography>
			</Toolbar>

			<Typography variant="caption" color="text.secondary">
				{t.settings.persistHint}
			</Typography>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.scanSectionTitle}</Typography>
				<Box
					sx={{
						display: 'flex',
						flexWrap: 'wrap',
						gap: 2,
					}}
				>
					<FileSizeLimitField
						label={t.settings.ignoreSmallerThan}
						hint={t.settings.ignoreSmallerThanHint}
						unitLabel={t.settings.fileSizeUnit}
						units={t.settings.fileSizeUnits}
						bytes={draft.ignore_smaller_than_bytes}
						defaultUnit="B"
						invalidMessage={t.settings.fileSizeInvalid}
						errorMessage={sizeRangeInvalid ? t.settings.fileSizeRangeInvalid : undefined}
						onChange={(ignore_smaller_than_bytes) => {
							if (ignore_smaller_than_bytes == null) return
							updateDraft((settings) => ({ ...settings, ignore_smaller_than_bytes }))
						}}
					/>
					<FileSizeLimitField
						label={t.settings.ignoreLargerThan}
						hint={t.settings.ignoreLargerThanHint}
						unitLabel={t.settings.fileSizeUnit}
						units={t.settings.fileSizeUnits}
						bytes={draft.ignore_larger_than_bytes}
						nullable
						defaultUnit="GB"
						invalidMessage={t.settings.fileSizeInvalid}
						errorMessage={sizeRangeInvalid ? t.settings.fileSizeRangeInvalid : undefined}
						onChange={(ignore_larger_than_bytes) => updateDraft((settings) => ({ ...settings, ignore_larger_than_bytes }))}
					/>
				</Box>
				<Typography variant="body2" color="text.secondary">
					{t.settings.fullHashThreshold(FULL_HASH_THRESHOLD_MB)}
				</Typography>
				<Typography variant="body2" color="text.secondary">
					{t.settings.hashModeAuto}
				</Typography>
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.excludeSectionTitle}</Typography>
				<Box
					sx={{
						display: 'grid',
						gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
						gap: 2,
					}}
				>
					<StringChipEditor
						label={t.settings.excludePatterns}
						hint={t.settings.excludePatternsHint}
						values={draft.exclude_patterns}
						placeholder="*.tmp"
						compact
						onChange={(exclude_patterns) => updateDraft((s) => ({ ...s, exclude_patterns }))}
					/>
					<StringChipEditor
						label={t.settings.excludePaths}
						hint={t.settings.excludePathsHint}
						values={draft.exclude_paths}
						placeholder="**/.git/**"
						compact
						onChange={(exclude_paths) => updateDraft((s) => ({ ...s, exclude_paths }))}
					/>
				</Box>
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.metadataSectionTitle}</Typography>
				<Typography variant="body2" color="text.secondary">
					{t.settings.metadataSectionHint}
				</Typography>
				<Box
					sx={{
						display: 'grid',
						gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' },
						gap: 2,
					}}
				>
					{METADATA_SECTIONS.map((definition) => (
						<Paper key={definition.name} variant="outlined" sx={{ p: 1.25 }}>
							<MetadataSectionEditor
								definition={definition}
								value={draft[definition.name]}
								locale={locale}
								enabledLabel={t.settings.metadataEnabled}
								fieldsLabel={t.settings.metadataFields}
								fieldsHint={t.settings.metadataFieldsHint}
								tagsLabel={t.settings.metadataTags}
								tagsHint={t.settings.metadataTagsHint}
								onChange={(section) => updateDraft((settings) => ({ ...settings, [definition.name]: section }))}
							/>
						</Paper>
					))}
				</Box>
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.rulesSectionTitle}</Typography>
				<InfoRulesGlobals
					matchMode={draft.info_rules.match_mode}
					onMatchModeChange={(match_mode) =>
						updateDraft((s) => ({
							...s,
							info_rules: { ...s.info_rules, match_mode },
						}))}
				/>

				<RulesLayout>
					<RuleList variant="outlined">
						<List dense disablePadding>
							{rules.map((rule, index) => (
								<ListItemButton
									key={index}
									selected={index === selectedRuleIndex}
									onClick={() => setSelectedRuleIndex(index)}
									sx={{ opacity: rule.enabled ? 1 : 0.55 }}
								>
									<ListItemText
										primary={ruleSummary(rule, index)}
										secondary={rule.enabled ? undefined : t.settings.ruleInactive}
										primaryTypographyProps={{ noWrap: true, fontSize: 13 }}
									/>
								</ListItemButton>
							))}
						</List>
						<Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, p: 1, borderTop: 1, borderColor: 'divider' }}>
							<Button
								size="small"
								onClick={() =>
									updateDraft((s) => {
										const nextRules = [...s.info_rules.rules, emptyRule()]
										return {
											...s,
											info_rules: { ...s.info_rules, rules: nextRules },
										}
									})}
							>
								{t.settings.addRule}
							</Button>
							<IconBtn
								disabled={selectedRuleIndex <= 0}
								onClick={() =>
									updateDraft((s) => {
										const next = [...s.info_rules.rules]
										const idx = selectedRuleIndex
										;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
										setSelectedRuleIndex(idx - 1)
										return { ...s, info_rules: { ...s.info_rules, rules: next } }
									})}
							>
								<ArrowUpwardIcon fontSize="small" />
							</IconBtn>
							<IconBtn
								disabled={selectedRuleIndex >= rules.length - 1}
								onClick={() =>
									updateDraft((s) => {
										const next = [...s.info_rules.rules]
										const idx = selectedRuleIndex
										;[next[idx + 1], next[idx]] = [next[idx], next[idx + 1]]
										setSelectedRuleIndex(idx + 1)
										return { ...s, info_rules: { ...s.info_rules, rules: next } }
									})}
							>
								<ArrowDownwardIcon fontSize="small" />
							</IconBtn>
							<IconBtn
								disabled={!selectedRule}
								onClick={() =>
									updateDraft((s) => {
										const copy = structuredClone(selectedRule)
										const next = [...s.info_rules.rules]
										next.splice(selectedRuleIndex + 1, 0, copy)
										setSelectedRuleIndex(selectedRuleIndex + 1)
										return { ...s, info_rules: { ...s.info_rules, rules: next } }
									})}
							>
								<ContentCopyIcon fontSize="small" />
							</IconBtn>
						</Box>
					</RuleList>

					<Box>
						{selectedRule
							? (
								<InfoRuleEditor
									rule={selectedRule}
									onChange={(rule) =>
										updateDraft((s) => {
											const nextRules = [...s.info_rules.rules]
											nextRules[selectedRuleIndex] = rule
											return { ...s, info_rules: { ...s.info_rules, rules: nextRules } }
										})}
									onDelete={() =>
										updateDraft((s) => {
											const nextRules = s.info_rules.rules.filter((_, i) => i !== selectedRuleIndex)
											setSelectedRuleIndex(Math.max(0, selectedRuleIndex - 1))
											return { ...s, info_rules: { ...s.info_rules, rules: nextRules } }
										})}
								/>
							)
							: (
								<Typography variant="body2" color="text.secondary">
									{t.settings.noRules}
								</Typography>
							)}
					</Box>
				</RulesLayout>
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Box
					sx={{
						display: 'grid',
						gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' },
						gap: 2,
						alignItems: 'start',
					}}
				>
					<StringChipEditor
						label={t.settings.knownInfoKeysTitle}
						hint={t.settings.knownInfoKeysHint}
						values={knownInfoKeys}
						placeholder={t.settings.knownInfoKeysPlaceholder}
						minRows={2}
						onChange={(values) => {
							saveKnownInfoKeys(values)
							setKnownInfoKeys(values)
						}}
					/>
					<StringChipEditor
						label={t.settings.knownDatetimeKeysTitle}
						hint={t.settings.knownDatetimeKeysHint}
						values={knownDatetimeKeys}
						placeholder={t.settings.knownDatetimeKeysPlaceholder}
						minRows={2}
						onChange={(values) => {
							saveKnownDatetimeKeys(values)
							setKnownDatetimeKeys(values)
						}}
					/>
					<StringChipEditor
						label={t.settings.knownTagsTitle}
						hint={t.settings.knownTagsHint}
						values={knownTags}
						placeholder={t.settings.knownTagsPlaceholder}
						minRows={2}
						reorderable
						moveEarlierAria={t.settings.knownTagsMoveEarlier}
						moveLaterAria={t.settings.knownTagsMoveLater}
						onChange={(values) => {
							saveKnownTags(values)
							setKnownTags(values)
						}}
					/>
				</Box>
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.groupPresetsTitle}</Typography>
				<Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
					{t.settings.groupPresetsHint}
				</Typography>
				{groupPresets.length === 0
					? (
						<Typography variant="body2" color="text.secondary">
							{t.settings.groupPresetsEmpty}
						</Typography>
					)
					: (
						<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
							{groupPresets.map((preset, index) => (
								<Box
									key={index}
									sx={{
										display: 'flex',
										alignItems: 'center',
										gap: 1,
										minHeight: 32,
										px: 1,
										border: (theme) => `1px solid ${theme.palette.divider}`,
										borderRadius: 1,
									}}
								>
									<Typography
										variant="body2"
										sx={{ fontWeight: 600, width: 28, flexShrink: 0 }}
									>
										{index + 1}
									</Typography>
									<Typography
										variant="body2"
										sx={{
											flex: 1,
											minWidth: 0,
											overflow: 'hidden',
											textOverflow: 'ellipsis',
											whiteSpace: 'nowrap',
										}}
									>
										{formatGroupBy(preset.groupBy, groupSpecLabels)}
									</Typography>
									<Tooltip title={t.settings.groupPresetDeleteAria(index + 1)}>
										<IconButton
											size="small"
											aria-label={t.settings.groupPresetDeleteAria(index + 1)}
											onClick={() => {
												const next = removeGroupPreset(groupPresets, index)
												saveGroupPresets(next)
												setGroupPresets(next)
											}}
										>
											<DeleteOutline fontSize="small" />
										</IconButton>
									</Tooltip>
								</Box>
							))}
						</Box>
					)}
			</SettingsCard>

			<SettingsCard variant="outlined">
				<Typography variant="subtitle2">{t.settings.dbSessionTitle}</Typography>
				<Typography variant="body2" color="text.secondary">
					{t.settings.dbSessionBody}
				</Typography>
			</SettingsCard>

			{confirmCopy
				? (
					<ConfirmDialog
						open
						title={confirmCopy.title}
						message={confirmCopy.message}
						confirmText={confirmCopy.confirmText}
						cancelText={t.settings.cancel}
						confirmColor={confirmCopy.confirmColor}
						loading={confirmBusy}
						onClose={() => setConfirm(null)}
						onConfirm={handleConfirm}
					/>
				)
				: null}
		</Root>
	)
}

function IconBtn({
	children,
	disabled,
	onClick,
}: {
	children: React.ReactNode
	disabled?: boolean
	onClick: () => void
}) {
	return (
		<Button size="small" variant="outlined" disabled={disabled} onClick={onClick} sx={{ minWidth: 32, px: 0.75 }}>
			{children}
		</Button>
	)
}
