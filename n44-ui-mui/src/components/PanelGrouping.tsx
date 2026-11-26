import {
	Box,
	Button,
	Tooltip,
	Typography,
} from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import { useI18n } from 'n44-ui-core'
import { useMemo, useState } from 'react'
import {
	appendGroupPreset,
	formatGroupBy,
	type GroupPreset,
	type GroupSpecLabels,
	MAX_GROUP_PRESETS,
	removeGroupPreset,
	replaceGroupPreset,
	saveGroupPresets,
} from '../lib/groupPresets'
import { type GroupBy, groupByEquals, type GroupField, type GroupSpec } from '../lib/groupTree'
import { GroupFieldPicker } from './GroupFieldPicker'
import { GroupPresetDialog, type GroupPresetDialogMode } from './GroupPresetDialog'

const Root = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1.5),
	padding: theme.spacing(1.25, 1.5, 1.75),
}))

const SectionCard = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	padding: theme.spacing(1.25, 1.25, 1.5),
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
	backgroundColor: theme.palette.action.hover,
}))

const SectionTitle = styled(Typography)(({ theme }) => ({
	fontWeight: 600,
	fontSize: theme.typography.pxToRem(13),
	lineHeight: 1.3,
}))

const LevelsStack = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(2),
	paddingTop: theme.spacing(0.5),
}))

const LevelBlock = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	minWidth: 0,
	// Outlined Select shrink label sits above the control and needs air.
	paddingTop: theme.spacing(1),
}))

const PresetRow = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	gap: theme.spacing(0.75),
	alignItems: 'center',
}))

const PresetBtn = styled(Button, {
	shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
	minWidth: 32,
	width: 32,
	height: 32,
	padding: 0,
	border: `1px solid ${active ? theme.palette.primary.main : theme.palette.divider}`,
	backgroundColor: active ? alpha(theme.palette.primary.main, 0.12) : theme.palette.background.paper,
	fontWeight: 600,
	fontSize: 13,
}))

const Actions = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	gap: theme.spacing(1),
}))

const Hint = styled(Typography)(({ theme }) => ({
	fontSize: theme.typography.pxToRem(11.5),
	color: theme.palette.text.secondary,
	lineHeight: 1.35,
}))

type Props = {
	groupBy: GroupBy
	tagOptions: string[]
	presets: GroupPreset[]
	onChangeGroupBy: (next: GroupBy) => void
	onChangePresets: (next: GroupPreset[]) => void
	onApplyPreset: (groupBy: GroupBy) => void
}

export function PanelGrouping({
	groupBy,
	tagOptions,
	presets,
	onChangeGroupBy,
	onChangePresets,
	onApplyPreset,
}: Props) {
	const { t } = useI18n()
	const [dialog, setDialog] = useState<GroupPresetDialogMode | null>(null)

	const labels: GroupSpecLabels = useMemo(() => {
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

	const setLevel = (index: 0 | 1 | 2, spec: GroupSpec | null) => {
		const next: GroupBy = [...groupBy] as GroupBy
		if (index === 0) {
			if (!spec) next[0] = null
			else next[0] = spec
			if (!next[0]) {
				next[1] = null
				next[2] = null
			}
		} else if (index === 1) {
			next[1] = spec
			if (!next[1]) next[2] = null
		} else {
			next[2] = spec
		}
		onChangeGroupBy(next)
	}

	const persist = (next: GroupPreset[]) => {
		saveGroupPresets(next)
		onChangePresets(next)
	}

	return (
		<Root>
			<SectionCard>
				<SectionTitle>{t.main.groupLevelsTitle}</SectionTitle>
				<LevelsStack>
					<LevelBlock>
						<GroupFieldPicker
							stacked
							label={t.main.groupBy1}
							value={groupBy[0]}
							tagOptions={tagOptions}
							onChange={(spec) => {
								if (!spec) setLevel(0, null)
								else setLevel(0, spec)
							}}
						/>
					</LevelBlock>
					<LevelBlock>
						<GroupFieldPicker
							stacked
							label={t.main.groupBy2}
							value={groupBy[1]}
							tagOptions={tagOptions}
							clearable
							disabled={!groupBy[0]}
							onChange={(spec) => setLevel(1, spec)}
						/>
					</LevelBlock>
					<LevelBlock>
						<GroupFieldPicker
							stacked
							label={t.main.groupBy3}
							value={groupBy[2]}
							tagOptions={tagOptions}
							clearable
							disabled={!groupBy[1]}
							onChange={(spec) => setLevel(2, spec)}
						/>
					</LevelBlock>
				</LevelsStack>
			</SectionCard>

			<SectionCard>
				<SectionTitle>{t.main.groupPresetsTitle}</SectionTitle>
				{presets.length === 0
					? <Hint>{t.main.groupPresetEmpty}</Hint>
					: (
						<PresetRow role="group" aria-label={t.main.groupPresetsAria}>
							{presets.map((preset, index) => {
								const active = groupByEquals(groupBy, preset.groupBy)
								const tip = formatGroupBy(preset.groupBy, labels)
								return (
									<Tooltip key={index} title={tip}>
										<PresetBtn
											size="small"
											active={active}
											aria-label={t.main.groupPresetApplyAria(index + 1)}
											aria-pressed={active}
											onClick={() => onApplyPreset(preset.groupBy)}
										>
											{index + 1}
										</PresetBtn>
									</Tooltip>
								)
							})}
						</PresetRow>
					)}
				<Actions>
					<Button
						size="small"
						variant="outlined"
						disabled={!groupBy[0]}
						onClick={() => setDialog('save')}
					>
						{t.main.groupPresetSave}
					</Button>
					<Button
						size="small"
						variant="outlined"
						color="error"
						disabled={presets.length === 0}
						onClick={() => setDialog('delete')}
					>
						{t.main.groupPresetDelete}
					</Button>
				</Actions>
				{presets.length >= MAX_GROUP_PRESETS && (
					<Hint>{t.main.groupPresetFull}</Hint>
				)}
				{!groupBy[0] && <Hint>{t.main.groupPresetNeedLevel}</Hint>}
			</SectionCard>

			{dialog && (
				<GroupPresetDialog
					open
					mode={dialog}
					presets={presets}
					currentGroupBy={groupBy}
					labels={labels}
					onClose={() => setDialog(null)}
					onSaveReplace={(index) => {
						persist(replaceGroupPreset(presets, index, groupBy))
						setDialog(null)
					}}
					onSaveAdd={() => {
						persist(appendGroupPreset(presets, groupBy))
						setDialog(null)
					}}
					onDelete={(index) => {
						persist(removeGroupPreset(presets, index))
						setDialog(null)
					}}
				/>
			)}
		</Root>
	)
}
