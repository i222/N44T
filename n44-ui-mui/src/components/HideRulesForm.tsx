import FilterAltOffOutlined from '@mui/icons-material/FilterAltOffOutlined'
import {
	Autocomplete,
	Box,
	IconButton,
	TextField,
	Tooltip,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import { type FilterFacets, mimeLabel, useI18n } from 'n44-ui-core'
import { useMemo } from 'react'
import { emptyHideRules, type HideRules, isHideRulesActive } from '../lib/hideRules'
import { mergeKnownTags } from '../lib/knownTags'
import { DateRangeButton } from './DateRangeButton'
import { FacetMultiSelect } from './FacetMultiSelect'

const Root = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
}))

const Row = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	alignItems: 'center',
	gap: theme.spacing(1),
}))

const TagSelect = styled(Autocomplete<string, true, false, true>)(({ theme }) => ({
	width: '100%',
	'& .MuiInputBase-root': {
		minHeight: 32,
		backgroundColor: theme.palette.background.paper,
	},
}))

type Props = {
	rules: HideRules
	facets: FilterFacets
	disabled?: boolean
	onChangeRules: (next: HideRules) => void
}

export function HideRulesForm({ rules, facets, disabled = false, onChangeRules }: Props) {
	const { t } = useI18n()
	const media = rules.media_types ?? []
	const mime = rules.mime_types ?? []
	const extensions = rules.extensions ?? []
	const tags = rules.tags ?? []
	const active = isHideRulesActive(rules)
	const tagOptions = useMemo(() => mergeKnownTags(facets.tags), [facets.tags])

	return (
		<Root sx={{ opacity: disabled ? 0.55 : 1, pointerEvents: disabled ? 'none' : 'auto' }}>
			<Row>
				<FacetMultiSelect
					ariaLabel={t.filter.typeAria}
					placeholder={t.filter.typePlaceholder}
					options={facets.media_types}
					selected={media}
					width={120}
					onChange={(media_types) => onChangeRules({ ...rules, media_types })}
				/>
				<FacetMultiSelect
					ariaLabel={t.filter.mimeAria}
					placeholder={t.filter.mimePlaceholder}
					options={facets.mime_types}
					selected={mime}
					width={120}
					formatOption={mimeLabel}
					onChange={(mime_types) => onChangeRules({ ...rules, mime_types })}
				/>
				<FacetMultiSelect
					ariaLabel={t.filter.extensionAria}
					placeholder={t.filter.extensionPlaceholder}
					options={facets.extensions}
					selected={extensions}
					width={100}
					onChange={(extensions) => onChangeRules({ ...rules, extensions })}
				/>
			</Row>
			<TagSelect
				multiple
				freeSolo
				size="small"
				options={tagOptions}
				value={tags}
				onChange={(_event, values) =>
					onChangeRules({ ...rules, tags: values.length ? values : null })}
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
			<Row>
				<DateRangeButton
					created={{ from: rules.created_from, to: rules.created_to }}
					modified={{ from: rules.modified_from, to: rules.modified_to }}
					onChangeCreated={(created_from, created_to) => onChangeRules({ ...rules, created_from, created_to })}
					onChangeModified={(modified_from, modified_to) => onChangeRules({ ...rules, modified_from, modified_to })}
				/>
				<Tooltip title={t.hide.resetTooltip}>
					<span>
						<IconButton
							aria-label={t.hide.resetAria}
							disabled={!active}
							size="small"
							onClick={() => onChangeRules(emptyHideRules())}
						>
							<FilterAltOffOutlined fontSize="small" />
						</IconButton>
					</span>
				</Tooltip>
			</Row>
		</Root>
	)
}
