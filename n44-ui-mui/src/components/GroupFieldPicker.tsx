import {
	Autocomplete,
	Box,
	FormControl,
	InputLabel,
	MenuItem,
	Select,
	type SelectChangeEvent,
	TextField,
	Typography,
} from '@mui/material'
import { styled } from '@mui/material/styles'
import { useI18n } from 'n44-ui-core'
import {
	type DateGrain,
	type GroupField,
	type GroupSpec,
	isDateGroupField,
	isTagsGroupField,
	normalizeGroupSpec,
} from '../lib/groupTree'

const NONE = '__none'
const CONTROL_H = 32

const Root = styled(Box, {
	shouldForwardProp: (prop) => prop !== 'stacked',
})<{ stacked?: boolean }>(({ theme, stacked }) => ({
	display: 'flex',
	alignItems: stacked ? 'stretch' : 'center',
	flexDirection: stacked ? 'column' : 'row',
	gap: theme.spacing(stacked ? 1 : 0.75),
	minWidth: 0,
	flexWrap: stacked ? 'nowrap' : 'wrap',
	width: stacked ? '100%' : undefined,
}))

const FieldSelect = styled(Select<string>)({
	height: CONTROL_H,
	minWidth: 108,
	'& .MuiSelect-select': {
		boxSizing: 'border-box',
		height: CONTROL_H,
		minHeight: '32px !important',
		paddingTop: 4,
		paddingBottom: 4,
		lineHeight: '24px',
	},
})

const GrainSelect = styled(Select<DateGrain>)({
	height: CONTROL_H,
	minWidth: 88,
	'& .MuiSelect-select': {
		boxSizing: 'border-box',
		height: CONTROL_H,
		minHeight: '32px !important',
		paddingTop: 4,
		paddingBottom: 4,
		lineHeight: '24px',
	},
})

const TagOrderSelect = styled(Autocomplete<string, true, false, false>, {
	shouldForwardProp: (prop) => prop !== 'stacked',
})<{ stacked?: boolean }>(({ stacked }) => ({
	width: stacked ? '100%' : 200,
	'& .MuiInputBase-root': {
		minHeight: CONTROL_H,
		height: stacked ? undefined : CONTROL_H,
		flexWrap: stacked ? 'wrap' : 'nowrap',
		fontSize: 13,
	},
}))

const Row = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(0.75),
	minWidth: 0,
	width: '100%',
	flexWrap: 'wrap',
}))

const FIELDS: GroupField[] = [
	'media_type',
	'mime_type',
	'extension',
	'created_at',
	'modified_at',
	'exif_model',
	'tags',
]

type Props = {
	label: string
	value: GroupSpec | null
	tagOptions: string[]
	onChange: (next: GroupSpec | null) => void
	clearable?: boolean
	disabled?: boolean
	/** Column layout for side panel (full width). */
	stacked?: boolean
}

export function GroupFieldPicker({
	label,
	value,
	tagOptions,
	onChange,
	clearable = false,
	disabled = false,
	stacked = false,
}: Props) {
	const { t } = useI18n()

	const fieldLabel = (field: GroupField): string => {
		switch (field) {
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

	const onField = (event: SelectChangeEvent<string>) => {
		const raw = event.target.value
		if (raw === NONE) {
			onChange(null)
			return
		}
		const field = raw as GroupField
		if (field === 'tags') {
			onChange(normalizeGroupSpec({ field: 'tags', tagOrder: value?.tagOrder ?? [] }))
			return
		}
		onChange(normalizeGroupSpec({ field, dateGrain: value?.dateGrain ?? 'month' }))
	}

	const onGrain = (event: SelectChangeEvent<DateGrain>) => {
		if (!value) return
		onChange(normalizeGroupSpec({ field: value.field, dateGrain: event.target.value as DateGrain }))
	}

	const showGrain = value != null && isDateGroupField(value.field)
	const showTags = value != null && isTagsGroupField(value.field)
	const tagOrder = value?.tagOrder ?? []
	const tagsNeedPick = showTags && tagOrder.length === 0

	const fieldControl = (
		<FormControl size="small" disabled={disabled} sx={stacked ? { flex: 1, minWidth: 120 } : undefined}>
			<InputLabel shrink id={`${label}-field`}>{label}</InputLabel>
			<FieldSelect
				labelId={`${label}-field`}
				label={label}
				displayEmpty
				notched
				value={value?.field ?? (clearable ? NONE : '')}
				onChange={onField}
				inputProps={{ 'aria-label': label }}
				fullWidth={stacked}
			>
				{clearable && <MenuItem value={NONE}>{t.group.none}</MenuItem>}
				{FIELDS.map((field) => (
					<MenuItem key={field} value={field}>
						{fieldLabel(field)}
					</MenuItem>
				))}
			</FieldSelect>
		</FormControl>
	)

	const grainControl = showGrain
		? (
			<FormControl size="small" disabled={disabled} sx={stacked ? { minWidth: 100 } : undefined}>
				<GrainSelect
					value={value?.dateGrain ?? 'month'}
					onChange={onGrain}
					inputProps={{ 'aria-label': `${label} grain` }}
					fullWidth={stacked}
				>
					<MenuItem value="year">{t.group.grainYear}</MenuItem>
					<MenuItem value="month">{t.group.grainMonth}</MenuItem>
					<MenuItem value="day">{t.group.grainDay}</MenuItem>
				</GrainSelect>
			</FormControl>
		)
		: null

	const tagsControl = showTags
		? (
			<TagOrderSelect
				stacked={stacked}
				multiple
				size="small"
				options={tagOptions}
				value={tagOrder}
				disabled={disabled}
				onChange={(_event, values) => {
					if (!value) return
					onChange(normalizeGroupSpec({ field: 'tags', tagOrder: values }))
				}}
				renderInput={(params) => (
					<TextField
						{...params}
						size="small"
						error={tagsNeedPick}
						placeholder={tagOrder.length === 0 ? t.group.tagsOrderPlaceholder : undefined}
						helperText={tagsNeedPick ? t.group.tagsOrderRequired : undefined}
						FormHelperTextProps={{ sx: { margin: 0, whiteSpace: 'nowrap' } }}
					/>
				)}
			/>
		)
		: null

	if (stacked) {
		return (
			<Root stacked>
				<Row>
					{fieldControl}
					{grainControl}
				</Row>
				{tagsControl}
			</Root>
		)
	}

	return (
		<Root>
			{fieldControl}
			{grainControl}
			{tagsControl}
			{tagsNeedPick && (
				<Typography variant="caption" color="error" sx={{ display: 'none' }}>
					{t.group.tagsOrderRequired}
				</Typography>
			)}
		</Root>
	)
}
