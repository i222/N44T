import { Box } from '@mui/material'
import { styled } from '@mui/material/styles'
import { type AFileFilter, type FilterFacets, mimeLabel, useI18n } from 'n44-ui-core'
import { DateRangeButton } from './DateRangeButton'
import { FacetMultiSelect } from './FacetMultiSelect'

const Root = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexDirection: 'column',
	gap: theme.spacing(1),
	padding: 0,
}))

const Row = styled(Box)(({ theme }) => ({
	display: 'flex',
	flexWrap: 'wrap',
	alignItems: 'center',
	gap: theme.spacing(1),
}))

type Props = {
	filter: AFileFilter
	facets: FilterFacets
	onChange: (next: AFileFilter) => void
}

/** Include facets for the side-panel Filters section (type / mime / ext / dates). */
export function PanelFilters({ filter, facets, onChange }: Props) {
	const { t } = useI18n()
	const media = filter.media_types ?? (filter.media_type ? [filter.media_type] : [])
	const mime = filter.mime_types ?? (filter.mime_type ? [filter.mime_type] : [])
	const extensions = filter.extensions ?? (filter.extension ? [filter.extension] : [])

	return (
		<Root>
			<Row>
				<FacetMultiSelect
					ariaLabel={t.filter.typeAria}
					placeholder={t.filter.typePlaceholder}
					options={facets.media_types}
					selected={media}
					width={120}
					onChange={(media_types) => onChange({ ...filter, media_types, media_type: null })}
				/>
				<FacetMultiSelect
					ariaLabel={t.filter.mimeAria}
					placeholder={t.filter.mimePlaceholder}
					options={facets.mime_types}
					selected={mime}
					width={120}
					formatOption={mimeLabel}
					onChange={(mime_types) => onChange({ ...filter, mime_types, mime_type: null })}
				/>
				<FacetMultiSelect
					ariaLabel={t.filter.extensionAria}
					placeholder={t.filter.extensionPlaceholder}
					options={facets.extensions}
					selected={extensions}
					width={100}
					onChange={(extensions) => onChange({ ...filter, extensions, extension: null })}
				/>
			</Row>
			<Row>
				<DateRangeButton
					created={{ from: filter.created_from, to: filter.created_to }}
					modified={{ from: filter.modified_from, to: filter.modified_to }}
					onChangeCreated={(created_from, created_to) => onChange({ ...filter, created_from, created_to })}
					onChangeModified={(modified_from, modified_to) => onChange({ ...filter, modified_from, modified_to })}
				/>
			</Row>
		</Root>
	)
}
