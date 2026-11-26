import AccountTreeOutlined from '@mui/icons-material/AccountTreeOutlined'
import ClearOutlined from '@mui/icons-material/ClearOutlined'
import TableRowsOutlined from '@mui/icons-material/TableRowsOutlined'
import {
	Autocomplete,
	Box,
	Button,
	InputAdornment,
	IconButton,
	TextField,
	ToggleButton,
	ToggleButtonGroup,
	Tooltip,
} from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import { type AFileFilter, type FilterFacets, useI18n } from 'n44-ui-core'
import { useMemo } from 'react'
import {
	formatGroupBy,
	type GroupPreset,
	type GroupSpecLabels,
} from '../lib/groupPresets'
import { type GroupBy, groupByEquals, type GroupField } from '../lib/groupTree'
import { mergeKnownTags } from '../lib/knownTags'

const CONTROL_H = 32

export type ViewMode = 'table' | 'group'

const Root = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	alignItems: 'center',
	gap: theme.spacing(1.5),
	padding: theme.spacing(1, 2),
	borderBottom: `1px solid ${theme.palette.divider}`,
	backgroundColor: theme.palette.background.paper,
	flexShrink: 0,
}))

const SearchField = styled(TextField)({
	width: 160,
	'& .MuiInputBase-root': {
		height: CONTROL_H,
	},
})

const TagSelect = styled(Autocomplete<string, true, false, true>)({
	width: 220,
	'& .MuiInputBase-root': {
		height: CONTROL_H,
		flexWrap: 'nowrap',
	},
})

const ModeGroup = styled(ToggleButtonGroup)({
	'& .MuiToggleButton-root': {
		width: CONTROL_H,
		height: CONTROL_H,
		padding: 0,
	},
})

const PresetGroup = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	alignItems: 'center',
	gap: theme.spacing(0.5),
}))

const PresetBtn = styled(Button, {
	shouldForwardProp: (prop) => prop !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
	minWidth: CONTROL_H,
	width: CONTROL_H,
	height: CONTROL_H,
	padding: 0,
	border: `1px solid ${active ? theme.palette.primary.main : theme.palette.divider}`,
	backgroundColor: active ? alpha(theme.palette.primary.main, 0.12) : theme.palette.background.paper,
	fontWeight: 600,
	fontSize: 13,
}))

const Spacer = styled(Box)({
	flex: 1,
	minWidth: 8,
})

type Props = {
	filter: AFileFilter
	facets: FilterFacets
	viewMode: ViewMode
	groupBy: GroupBy
	presets: GroupPreset[]
	onChangeFilter: (next: AFileFilter) => void
	onChangeViewMode: (mode: ViewMode) => void
	onApplyPreset: (groupBy: GroupBy) => void
}

export function MainToolbar({
	filter,
	facets,
	viewMode,
	groupBy,
	presets,
	onChangeFilter,
	onChangeViewMode,
	onApplyPreset,
}: Props) {
	const { t } = useI18n()
	const tags = filter.tags ?? (filter.tag ? [filter.tag] : [])
	const query = filter.query ?? ''
	const tagOptions = useMemo(() => mergeKnownTags(facets.tags), [facets.tags])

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

	return (
		<Root>
			<SearchField
				size="small"
				value={query}
				placeholder={t.filter.searchPlaceholder}
				inputProps={{ 'aria-label': t.filter.searchAria }}
				onChange={(event) => onChangeFilter({ ...filter, query: event.target.value || null })}
				InputProps={{
					endAdornment: query
						? (
							<InputAdornment position="end">
								<IconButton
									size="small"
									aria-label={t.filter.clearSearchAria}
									onClick={() => onChangeFilter({ ...filter, query: null })}
									edge="end"
								>
									<ClearOutlined fontSize="small" />
								</IconButton>
							</InputAdornment>
						)
						: null,
				}}
			/>

			<TagSelect
				multiple
				freeSolo
				size="small"
				options={tagOptions}
				value={tags}
				onChange={(_event, values) =>
					onChangeFilter({
						...filter,
						tags: values.length ? values : null,
						tag: null,
					})}
				renderInput={(params) => (
					<TextField
						{...params}
						size="small"
						placeholder={tags.length === 0 ? t.filter.tagsPlaceholder : undefined}
					/>
				)}
			/>

			<ModeGroup
				exclusive
				size="small"
				value={viewMode}
				onChange={(_e, next) => {
					if (next === 'table' || next === 'group') onChangeViewMode(next)
				}}
			>
				<ToggleButton value="table" aria-label={t.main.modeTableAria}>
					<TableRowsOutlined fontSize="small" />
				</ToggleButton>
				<ToggleButton value="group" aria-label={t.main.modeGroupAria}>
					<AccountTreeOutlined fontSize="small" />
				</ToggleButton>
			</ModeGroup>

			{presets.length > 0 && (
				<PresetGroup role="group" aria-label={t.main.groupPresetsAria}>
					{presets.map((preset, index) => {
						const active = viewMode === 'group' && groupByEquals(groupBy, preset.groupBy)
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
				</PresetGroup>
			)}

			<Spacer />
		</Root>
	)
}
