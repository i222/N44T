import AddIcon from '@mui/icons-material/Add'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import {
	Autocomplete,
	Box,
	Chip,
	FormControlLabel,
	Grid,
	IconButton,
	MenuItem,
	Select,
	Switch,
	TextField,
	Typography,
} from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import {
	mergeInfoRuleSet,
	SCANNER_MEDIA_TYPES,
	splitInfoRuleSet,
	type StoredInfoRule,
} from 'n44-ui-core'
import { useI18n } from 'n44-ui-core'
import { useState, type ReactNode } from 'react'
import { StringChipEditor } from './StringChipEditor'

type Props = {
	rule: StoredInfoRule
	onChange: (rule: StoredInfoRule) => void
	onDelete: () => void
}

const RuleSection = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.25),
	padding: theme.spacing(1.25, 1.5),
	borderRadius: theme.shape.borderRadius,
	border: `1px solid ${theme.palette.divider}`,
	backgroundColor:
		theme.palette.mode === 'light'
			? alpha(theme.palette.primary.main, 0.02)
			: alpha(theme.palette.common.white, 0.02),
}))

const SectionHeader = styled(Box)({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: 8,
	minHeight: 28,
})

const NEW_PARAM_ID = '__new__'

function formatParamValues(values: string[]): string {
	return values.join(', ')
}

function parseParamValues(raw: string): string[] {
	return raw
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)
}

type InfoRuleParamsProps = {
	infoFields: Record<string, string[]>
	onChange: (next: Record<string, string[]>) => void
}

function InfoRuleParams({ infoFields, onChange }: InfoRuleParamsProps) {
	const { t } = useI18n()
	const [editingKey, setEditingKey] = useState<string | null>(null)
	const [draftKey, setDraftKey] = useState('')
	const [draftValue, setDraftValue] = useState('')

	const entries = Object.entries(infoFields)

	const startEdit = (key: string, values: string[]) => {
		setEditingKey(key)
		setDraftKey(key)
		setDraftValue(formatParamValues(values))
	}

	const startAdd = () => {
		setEditingKey(NEW_PARAM_ID)
		setDraftKey('')
		setDraftValue('')
	}

	const cancelEdit = () => {
		setEditingKey(null)
		setDraftKey('')
		setDraftValue('')
	}

	const saveEdit = () => {
		const nextKey = draftKey.trim()
		if (!nextKey || nextKey === 'tags') return

		const nextValues = parseParamValues(draftValue)
		const next = { ...infoFields }

		if (editingKey && editingKey !== NEW_PARAM_ID && editingKey !== nextKey) {
			delete next[editingKey]
		}

		next[nextKey] = nextValues
		onChange(next)
		cancelEdit()
	}

	const deleteParam = (key: string) => {
		const next = { ...infoFields }
		delete next[key]
		onChange(next)
		if (editingKey === key) cancelEdit()
	}

	return (
		<RuleSection>
			<SectionHeader>
				<Typography variant="subtitle2">{t.settings.ruleSetParamsSection}</Typography>
				<IconButton
					size="small"
					onClick={startAdd}
					disabled={editingKey === NEW_PARAM_ID}
					aria-label={t.settings.addInfoParam}
				>
					<AddIcon fontSize="small" />
				</IconButton>
			</SectionHeader>
			<Typography variant="caption" color="text.secondary">
				{t.settings.ruleSetParamsHint}
			</Typography>

			<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
				{entries.map(([key, values]) =>
					editingKey === key ? (
						<ParamEditRow
							key={key}
							draftKey={draftKey}
							draftValue={draftValue}
							onKeyChange={setDraftKey}
							onValueChange={setDraftValue}
							onSave={saveEdit}
							onCancel={cancelEdit}
							onDelete={() => deleteParam(key)}
						/>
					) : (
						<ParamViewRow
							key={key}
							paramKey={key}
							value={formatParamValues(values)}
							onEdit={() => startEdit(key, values)}
							onDelete={() => deleteParam(key)}
						/>
					),
				)}

				{editingKey === NEW_PARAM_ID ? (
					<ParamEditRow
						draftKey={draftKey}
						draftValue={draftValue}
						onKeyChange={setDraftKey}
						onValueChange={setDraftValue}
						onSave={saveEdit}
						onCancel={cancelEdit}
						onDelete={cancelEdit}
					/>
				) : null}

				{entries.length === 0 && editingKey !== NEW_PARAM_ID ? (
					<Typography variant="caption" color="text.secondary">
						{t.settings.ruleSetParamsEmpty}
					</Typography>
				) : null}
			</Box>
		</RuleSection>
	)
}

function ParamViewRow({
	paramKey,
	value,
	onEdit,
	onDelete,
}: {
	paramKey: string
	value: string
	onEdit: () => void
	onDelete: () => void
}) {
	const { t } = useI18n()

	return (
		<Box
			sx={{
				display: 'flex',
				alignItems: 'center',
				gap: 0.75,
				py: 0.25,
				minHeight: 32,
			}}
		>
			<Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
				<Box component="span" sx={{ color: 'text.secondary' }}>
					{paramKey}:
				</Box>{' '}
				{value || '—'}
			</Typography>
			<IconButton size="small" onClick={onEdit} aria-label={t.settings.editInfoParam}>
				<EditOutlinedIcon fontSize="small" />
			</IconButton>
			<IconButton size="small" onClick={onDelete} aria-label={t.settings.removeInfoField}>
				<DeleteOutlineIcon fontSize="small" />
			</IconButton>
		</Box>
	)
}

function ParamEditRow({
	draftKey,
	draftValue,
	onKeyChange,
	onValueChange,
	onSave,
	onCancel,
	onDelete,
}: {
	draftKey: string
	draftValue: string
	onKeyChange: (value: string) => void
	onValueChange: (value: string) => void
	onSave: () => void
	onCancel: () => void
	onDelete: () => void
}) {
	const { t } = useI18n()
	const canSave = draftKey.trim().length > 0 && draftKey.trim() !== 'tags'

	return (
		<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
			<TextField
				size="small"
				label={t.settings.paramKeyLabel}
				value={draftKey}
				sx={{ width: 140 }}
				onChange={(e) => onKeyChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault()
						if (canSave) onSave()
					}
				}}
			/>
			<TextField
				size="small"
				label={t.settings.paramValueLabel}
				value={draftValue}
				placeholder={t.settings.paramValuePlaceholder}
				sx={{ flex: 1, minWidth: 160 }}
				onChange={(e) => onValueChange(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault()
						if (canSave) onSave()
					}
				}}
			/>
			<IconButton size="small" color="primary" onClick={onSave} disabled={!canSave} aria-label={t.settings.saveInfoParam}>
				<CheckIcon fontSize="small" />
			</IconButton>
			<IconButton size="small" onClick={onCancel} aria-label={t.settings.cancelEditInfoParam}>
				<CloseIcon fontSize="small" />
			</IconButton>
			<IconButton size="small" color="error" onClick={onDelete} aria-label={t.settings.removeInfoField}>
				<DeleteOutlineIcon fontSize="small" />
			</IconButton>
		</Box>
	)
}

function RuleSectionBlock({ title, action, hint, children }: { title: string; action?: ReactNode; hint?: string; children: ReactNode }) {
	return (
		<RuleSection>
			<SectionHeader>
				<Typography variant="subtitle2">{title}</Typography>
				{action ?? <span />}
			</SectionHeader>
			{hint ? (
				<Typography variant="caption" color="text.secondary">
					{hint}
				</Typography>
			) : null}
			{children}
		</RuleSection>
	)
}

export function InfoRuleEditor({ rule, onChange, onDelete }: Props) {
	const { t } = useI18n()
	const { tags, infoFields } = splitInfoRuleSet(rule.set)

	const updateSet = (nextTags: string[], nextInfoFields: Record<string, string[]>) => {
		onChange({ ...rule, set: mergeInfoRuleSet(nextTags, nextInfoFields) })
	}

	return (
		<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
			<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
				<Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
					<Typography variant="subtitle2">{t.settings.ruleTitle}</Typography>
					<FormControlLabel
						control={
							<Switch
								size="small"
								checked={rule.enabled}
								onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
								sx={{ ml: 0 }}
							/>
						}
						label={t.settings.ruleActive}
						sx={{ m: 0, gap: 0.5, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
					/>
					<FormControlLabel
						control={
							<Switch
								size="small"
								checked={rule.case_sensitive}
								onChange={(e) => onChange({ ...rule, case_sensitive: e.target.checked })}
							/>
						}
						label={t.settings.caseSensitive}
						sx={{ m: 0, gap: 0.5, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
					/>
				</Box>
				<IconButton size="small" color="error" onClick={onDelete} aria-label={t.settings.deleteRule}>
					<DeleteOutlineIcon fontSize="small" />
				</IconButton>
			</Box>

			<RuleSectionBlock title={t.settings.ruleSelectSection} hint={t.settings.ruleSetHint}>
				<Grid container spacing={1.5} sx={{ pb: 0.5 }}>
					<Grid item xs={12} md={6}>
						<StringChipEditor
							label={t.settings.rulePathAny}
							hint={t.settings.rulePathAnyHint}
							values={rule.path_any}
							placeholder="**/folder/**"
							compact
							onChange={(path_any) => onChange({ ...rule, path_any })}
						/>
					</Grid>
					<Grid item xs={12} md={6}>
						<StringChipEditor
							label={t.settings.ruleFileNameAny}
							hint={t.settings.ruleFileNameAnyHint}
							values={rule.file_name_any}
							placeholder="Screenshot*"
							compact
							onChange={(file_name_any) => onChange({ ...rule, file_name_any })}
						/>
					</Grid>
					<Grid item xs={12} md={6}>
						<StringChipEditor
							label={t.settings.ruleExtensions}
							hint={t.settings.ruleExtensionsHint}
							values={rule.extensions}
							placeholder="jpg"
							compact
							onChange={(extensions) => onChange({ ...rule, extensions })}
						/>
					</Grid>
					<Grid item xs={12} md={6}>
						<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
							<Typography variant="caption" color="text.secondary">
								{t.settings.ruleMediaTypes}
							</Typography>
							<Typography variant="caption" color="text.secondary">
								{t.settings.ruleMediaTypesHint}
							</Typography>
							<Autocomplete
								multiple
								size="small"
								options={[...SCANNER_MEDIA_TYPES]}
								value={rule.media_types}
								onChange={(_, media_types) => onChange({ ...rule, media_types })}
								sx={{ maxWidth: 320 }}
								renderTags={(tagValues, getTagProps) =>
									tagValues.map((value, index) => {
										const { key, ...tagProps } = getTagProps({ index })
										return (
											<Chip
												key={key}
												{...tagProps}
												size="small"
												label={value}
												color="primary"
												variant="outlined"
											/>
										)
									})
								}
								renderInput={(params) => (
									<TextField
										{...params}
										placeholder={t.settings.ruleMediaTypesPlaceholder}
									/>
								)}
							/>
						</Box>
					</Grid>
				</Grid>
			</RuleSectionBlock>

			<Box
				sx={{
					display: 'grid',
					gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
					gap: 1.5,
					alignItems: 'stretch',
					'& > *': { minHeight: 160 },
				}}
			>
				<RuleSectionBlock title={t.settings.ruleSetTagsSection} hint={t.settings.ruleTagsHint}>
					<StringChipEditor
						label={t.settings.ruleTags}
						values={tags}
						compact
						onChange={(nextTags) => updateSet(nextTags, infoFields)}
					/>
				</RuleSectionBlock>

				<InfoRuleParams
					infoFields={infoFields}
					onChange={(nextInfoFields) => updateSet(tags, nextInfoFields)}
				/>
			</Box>
		</Box>
	)
}

export function InfoRulesGlobals({
	matchMode,
	onMatchModeChange,
}: {
	matchMode: 'all' | 'first'
	onMatchModeChange: (value: 'all' | 'first') => void
}) {
	const { t } = useI18n()
	const hint = matchMode === 'all' ? t.settings.matchModeAllHint : t.settings.matchModeFirstHint

	return (
		<Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
			<Typography variant="body2">{t.settings.matchModeLabel}</Typography>
			<Select
				size="small"
				value={matchMode}
				onChange={(e) => onMatchModeChange(e.target.value as 'all' | 'first')}
				sx={{ minWidth: 160 }}
			>
				<MenuItem value="all">{t.settings.matchModeAll}</MenuItem>
				<MenuItem value="first">{t.settings.matchModeFirst}</MenuItem>
			</Select>
			<Typography variant="caption" color="text.secondary">
				{hint}
			</Typography>
		</Box>
	)
}
