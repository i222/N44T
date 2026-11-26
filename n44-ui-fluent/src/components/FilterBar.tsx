import {
	Button,
	Input,
	makeStyles,
	mergeClasses,
	Tag,
	TagPicker,
	TagPickerControl,
	TagPickerGroup,
	TagPickerInput,
	TagPickerList,
	TagPickerOption,
	tokens,
	Tooltip,
} from '@fluentui/react-components'
import { ArrowResetRegular } from '@fluentui/react-icons'
import { type AFileFilter, type FilterFacets, mimeLabel, useI18n } from 'n44-ui-core'
import { DateRangeButton } from './DateRangeButton'
import { FacetMultiSelect } from './FacetMultiSelect'

const CTRL_H = '32px'

const useStyles = makeStyles({
	root: {
		display: 'flex',
		flexWrap: 'wrap',
		alignItems: 'center',
		columnGap: '8px',
		rowGap: '8px',
		padding: '8px 10px',
		borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
		backgroundColor: tokens.colorNeutralBackground1,
		boxSizing: 'border-box',
	},
	control: {
		flex: '0 0 auto',
		height: CTRL_H,
		minWidth: 0,
		overflow: 'hidden',
		boxSizing: 'border-box',
		'& .fui-Input, & .fui-TagPickerControl': {
			width: '100%',
			minWidth: '0 !important',
			maxWidth: '100%',
			minHeight: CTRL_H,
			height: CTRL_H,
			boxSizing: 'border-box',
		},
	},
	search: {
		width: '120px',
		maxWidth: '200px',
	},
	tags: {
		width: '180px',
		maxWidth: '280px',
	},
	iconBtn: {
		minWidth: '32px',
		width: '32px',
		height: CTRL_H,
		padding: 0,
		flex: '0 0 auto',
	},
})

type Props = {
	filter: AFileFilter
	facets: FilterFacets
	onChange: (next: AFileFilter) => void
}

function isFilterActive(filter: AFileFilter): boolean {
	return !!(
		filter.query
		|| (filter.media_types && filter.media_types.length > 0)
		|| filter.media_type
		|| (filter.mime_types && filter.mime_types.length > 0)
		|| filter.mime_type
		|| (filter.extensions && filter.extensions.length > 0)
		|| filter.extension
		|| filter.tag
		|| (filter.tags && filter.tags.length > 0)
		|| filter.created_from != null
		|| filter.created_to != null
		|| filter.modified_from != null
		|| filter.modified_to != null
	)
}

export function FilterBar({ filter, facets, onChange }: Props) {
	const styles = useStyles()
	const { t } = useI18n()
	const mediaSelected = filter.media_types ?? (filter.media_type ? [filter.media_type] : [])
	const mimeSelected = filter.mime_types ?? (filter.mime_type ? [filter.mime_type] : [])
	const extSelected = filter.extensions ?? (filter.extension ? [filter.extension] : [])
	const selectedTags = filter.tags ?? []
	const active = isFilterActive(filter)

	const resetAll = () => {
		onChange({
			sort_by: filter.sort_by ?? 'name',
			sort_dir: filter.sort_dir ?? 'asc',
		})
	}

	return (
		<div className={styles.root}>
			<div className={mergeClasses(styles.control, styles.search)}>
				<Input
					size="small"
					aria-label={t.filter.searchAria}
					value={filter.query ?? ''}
					placeholder={t.filter.searchPlaceholder}
					onChange={(_, data) => onChange({ ...filter, query: data.value || null })}
				/>
			</div>

			<FacetMultiSelect
				ariaLabel={t.filter.typeAria}
				placeholder={t.filter.typePlaceholder}
				options={facets.media_types}
				selected={mediaSelected}
				width={120}
				onChange={(media_types) => onChange({ ...filter, media_types, media_type: null })}
			/>
			<FacetMultiSelect
				ariaLabel={t.filter.mimeAria}
				placeholder={t.filter.mimePlaceholder}
				options={facets.mime_types}
				selected={mimeSelected}
				width={120}
				formatOption={mimeLabel}
				onChange={(mime_types) => onChange({ ...filter, mime_types, mime_type: null })}
			/>
			<FacetMultiSelect
				ariaLabel={t.filter.extensionAria}
				placeholder={t.filter.extensionPlaceholder}
				options={facets.extensions}
				selected={extSelected}
				width={80}
				onChange={(extensions) => onChange({ ...filter, extensions, extension: null })}
			/>

			<div className={mergeClasses(styles.control, styles.tags)}>
				<TagPicker
					selectedOptions={selectedTags}
					onOptionSelect={(_, data) => {
						if (data.value === 'no-options') return
						onChange({
							...filter,
							tags: data.selectedOptions.length ? data.selectedOptions : null,
							tag: null,
						})
					}}
				>
					<TagPickerControl>
						<TagPickerGroup>
							{selectedTags.map((tag) => (
								<Tag key={tag} value={tag} shape="rounded" size="extra-small" dismissible>
									{tag}
								</Tag>
							))}
						</TagPickerGroup>
						<TagPickerInput placeholder={t.filter.tagsPlaceholder} aria-label={t.filter.tagsAria} />
					</TagPickerControl>
					<TagPickerList>
						{facets.tags.length === 0 ? (
							<TagPickerOption value="no-options">{t.filter.noTags}</TagPickerOption>
						) : (
							facets.tags
								.filter((tag) => !selectedTags.includes(tag))
								.map((tag) => (
									<TagPickerOption key={tag} value={tag} text={tag}>
										{tag}
									</TagPickerOption>
								))
						)}
					</TagPickerList>
				</TagPicker>
			</div>

			<DateRangeButton
				created={{ from: filter.created_from, to: filter.created_to }}
				modified={{ from: filter.modified_from, to: filter.modified_to }}
				onChangeCreated={(created_from, created_to) => onChange({ ...filter, created_from, created_to })}
				onChangeModified={(modified_from, modified_to) =>
					onChange({ ...filter, modified_from, modified_to })}
			/>
			<Tooltip content={t.filter.resetFiltersTooltip} relationship="label">
				<Button
					className={styles.iconBtn}
					appearance="subtle"
					icon={<ArrowResetRegular />}
					aria-label={t.filter.resetFiltersAria}
					disabled={!active}
					onClick={resetAll}
				/>
			</Tooltip>
		</div>
	)
}
