import { Autocomplete, Box, FormControlLabel, Switch, TextField, Typography } from '@mui/material'
import { type Locale, metadataFieldLabel, type MetadataSectionDefinition, metadataSectionLabel, type StoredMetadataSection } from 'n44-ui-core'
import { StringChipEditor } from './StringChipEditor'

type Props = {
	definition: MetadataSectionDefinition
	value: StoredMetadataSection
	locale: Locale
	fieldsLabel: string
	fieldsHint: string
	tagsLabel: string
	tagsHint: string
	enabledLabel: string
	onChange: (value: StoredMetadataSection) => void
}

export function MetadataSectionEditor({
	definition,
	value,
	locale,
	fieldsLabel,
	fieldsHint,
	tagsLabel,
	tagsHint,
	enabledLabel,
	onChange,
}: Props) {
	return (
		<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
			<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
				<Typography variant="subtitle2">{metadataSectionLabel(definition.name)}</Typography>
				<FormControlLabel
					control={
						<Switch
							size="small"
							checked={value.enabled}
							onChange={(_, enabled) => onChange({ ...value, enabled })}
						/>
					}
					label={enabledLabel}
				/>
			</Box>
			<Autocomplete
				multiple
				size="small"
				disableCloseOnSelect
				disabled={!value.enabled}
				options={[...definition.fields]}
				value={value.fields}
				getOptionLabel={(field) => metadataFieldLabel(field, locale, definition.name)}
				onChange={(_, fields) => onChange({ ...value, fields })}
				renderInput={(params) => <TextField {...params} label={fieldsLabel} helperText={fieldsHint} />}
			/>
			<Box sx={{ opacity: value.enabled ? 1 : 0.55, pointerEvents: value.enabled ? 'auto' : 'none' }}>
				<StringChipEditor
					label={tagsLabel}
					hint={tagsHint}
					values={value.tags}
					placeholder={definition.name === 'exif' ? 'exif' : undefined}
					onChange={(tags) => onChange({ ...value, tags })}
					compact
				/>
			</Box>
		</Box>
	)
}
