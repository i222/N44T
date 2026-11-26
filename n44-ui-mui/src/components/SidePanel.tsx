import FilterAltOffOutlined from '@mui/icons-material/FilterAltOffOutlined'
import {
	Autocomplete,
	Box,
	Button,
	Switch,
	Tab,
	Tabs,
	TextField,
	Typography,
} from '@mui/material'
import { alpha, styled } from '@mui/material/styles'
import { type AFileFilter, type FilterFacets, useI18n } from 'n44-ui-core'
import type { ReactNode } from 'react'
import { useMemo } from 'react'
import type { GroupPreset } from '../lib/groupPresets'
import type { GroupBy } from '../lib/groupTree'
import type { HideRules } from '../lib/hideRules'
import { isIncludeFilterActive, resetIncludeFilter } from '../lib/includeFilter'
import { mergeKnownTags } from '../lib/knownTags'
import type { SidePanelMode } from '../lib/sidePanelMode'
import { HideRulesForm } from './HideRulesForm'
import { PanelFilters } from './PanelFilters'
import { PanelGrouping } from './PanelGrouping'

const Root = styled(Box)(({ theme }) => ({
	flex: 1,
	minHeight: 0,
	height: '100%',
	maxHeight: '100%',
	display: 'flex',
	flexDirection: 'column',
	overflow: 'hidden',
	backgroundColor: theme.palette.background.paper,
	borderLeft: `1px solid ${theme.palette.divider}`,
}))

const TabsBar = styled(Box)(({ theme }) => ({
	flexShrink: 0,
	padding: theme.spacing(0.75, 1),
	borderBottom: `1px solid ${theme.palette.divider}`,
}))

const PanelTabs = styled(Tabs)(({ theme }) => ({
	minHeight: 28,
	'& .MuiTabs-flexContainer': {
		gap: 4,
		flexWrap: 'wrap',
	},
	'& .MuiTabs-indicator': {
		display: 'none',
	},
	'& .MuiTab-root': {
		minHeight: 28,
		minWidth: 0,
		padding: '0 10px',
		textTransform: 'none',
		fontSize: 12,
		lineHeight: 1.2,
		border: `1px solid ${theme.palette.divider}`,
		borderRadius: theme.shape.borderRadius,
		color: theme.palette.text.secondary,
		opacity: 1,
	},
	'& .MuiTab-root.Mui-selected': {
		borderColor: theme.palette.primary.main,
		backgroundColor: alpha(theme.palette.primary.main, 0.1),
		color: theme.palette.primary.main,
		fontWeight: 600,
	},
}))

const Body = styled(Box)({
	flex: 1,
	minHeight: 0,
	overflow: 'auto',
	display: 'flex',
	flexDirection: 'column',
	'& > *': {
		flex: 1,
		minHeight: 0,
	},
})

const FiltersRoot = styled(Box)(({ theme }) => ({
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

const SectionHeader = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'space-between',
	gap: theme.spacing(1),
	minHeight: 28,
}))

const SectionTitle = styled(Typography)(({ theme }) => ({
	fontWeight: 600,
	fontSize: theme.typography.pxToRem(13),
	lineHeight: 1.3,
	letterSpacing: 0.01,
}))

const SectionHint = styled(Typography)(({ theme }) => ({
	fontSize: theme.typography.pxToRem(11.5),
	lineHeight: 1.35,
	color: theme.palette.text.secondary,
}))

const HeaderActions = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	alignItems: 'center',
	gap: theme.spacing(0.5),
	flexShrink: 0,
}))

const CONTROL_H = 32

const SearchField = styled(TextField)(({ theme }) => ({
	width: '100%',
	'& .MuiInputBase-root': {
		height: CONTROL_H,
		backgroundColor: theme.palette.background.paper,
	},
}))

const TagSelect = styled(Autocomplete<string, true, false, true>)(({ theme }) => ({
	width: '100%',
	'& .MuiInputBase-root': {
		minHeight: CONTROL_H,
		backgroundColor: theme.palette.background.paper,
	},
}))

type Props = {
	mode: SidePanelMode
	filter: AFileFilter
	facets: FilterFacets
	hideRules: HideRules
	hideEnabled: boolean
	groupBy: GroupBy
	presets: GroupPreset[]
	onChangeMode: (mode: SidePanelMode) => void
	onChangeFilter: (next: AFileFilter) => void
	onChangeHideRules: (next: HideRules) => void
	onChangeHideEnabled: (enabled: boolean) => void
	onChangeGroupBy: (next: GroupBy) => void
	onChangePresets: (next: GroupPreset[]) => void
	onApplyPreset: (groupBy: GroupBy) => void
	infoBody: ReactNode
	selectionBody: ReactNode
}

export function SidePanel({
	mode,
	filter,
	facets,
	hideRules,
	hideEnabled,
	groupBy,
	presets,
	onChangeMode,
	onChangeFilter,
	onChangeHideRules,
	onChangeHideEnabled,
	onChangeGroupBy,
	onChangePresets,
	onApplyPreset,
	infoBody,
	selectionBody,
}: Props) {
	const { t } = useI18n()
	const tags = filter.tags ?? (filter.tag ? [filter.tag] : [])
	const includeActive = isIncludeFilterActive(filter)
	const tagOptions = useMemo(() => mergeKnownTags(facets.tags), [facets.tags])

	return (
		<Root>
			<TabsBar>
				<PanelTabs
					value={mode}
					onChange={(_e, next: SidePanelMode) => onChangeMode(next)}
					aria-label={t.main.sidePanelTabsAria}
					variant="scrollable"
					scrollButtons={false}
				>
					<Tab value="info" label={t.main.panelTabInfo} />
					<Tab value="filters" label={t.main.panelTabFilters} />
					<Tab value="selection" label={t.main.panelTabSelection} />
					<Tab value="grouping" label={t.main.panelTabGrouping} />
				</PanelTabs>
			</TabsBar>
			<Body>
				{mode === 'info' && infoBody}
				{mode === 'selection' && selectionBody}
				{mode === 'grouping' && (
					<PanelGrouping
						groupBy={groupBy}
						tagOptions={tagOptions}
						presets={presets}
						onChangeGroupBy={onChangeGroupBy}
						onChangePresets={onChangePresets}
						onApplyPreset={onApplyPreset}
					/>
				)}
				{mode === 'filters' && (
					<FiltersRoot>
						<SectionCard>
							<SearchField
								size="small"
								value={filter.query ?? ''}
								placeholder={t.filter.searchPlaceholder}
								inputProps={{ 'aria-label': t.filter.searchAria }}
								onChange={(event) =>
									onChangeFilter({ ...filter, query: event.target.value || null })}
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
										inputProps={{
											...params.inputProps,
											'aria-label': t.filter.tagsAria,
										}}
									/>
								)}
							/>
						</SectionCard>

						<SectionCard>
							<SectionHeader>
								<SectionTitle>{t.sidePanel.filtersTitle}</SectionTitle>
								<HeaderActions>
									<Button
										size="small"
										disabled={!includeActive}
										startIcon={<FilterAltOffOutlined fontSize="small" />}
										onClick={() => onChangeFilter(resetIncludeFilter(filter))}
									>
										{t.sidePanel.clearInclude}
									</Button>
								</HeaderActions>
							</SectionHeader>
							<PanelFilters filter={filter} facets={facets} onChange={onChangeFilter} />
						</SectionCard>

						<SectionCard>
							<SectionHeader>
								<Box minWidth={0}>
									<SectionTitle>{t.sidePanel.hideTitle}</SectionTitle>
									<SectionHint>{t.hide.matchAny}</SectionHint>
								</Box>
								<HeaderActions>
									<Switch
										size="small"
										checked={hideEnabled}
										onChange={(_, v) => onChangeHideEnabled(v)}
										inputProps={{ 'aria-label': t.hide.enable }}
									/>
								</HeaderActions>
							</SectionHeader>
							<HideRulesForm
								rules={hideRules}
								facets={facets}
								disabled={!hideEnabled}
								onChangeRules={onChangeHideRules}
							/>
						</SectionCard>
					</FiltersRoot>
				)}
			</Body>
		</Root>
	)
}
