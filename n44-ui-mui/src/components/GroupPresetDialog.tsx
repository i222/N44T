import {
	Button,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	FormControl,
	FormControlLabel,
	Radio,
	RadioGroup,
	Typography,
} from '@mui/material'
import { useI18n } from 'n44-ui-core'
import { useEffect, useState } from 'react'
import {
	formatGroupBy,
	type GroupPreset,
	type GroupSpecLabels,
	MAX_GROUP_PRESETS,
} from '../lib/groupPresets'
import type { GroupBy } from '../lib/groupTree'

export type GroupPresetDialogMode = 'save' | 'delete'

type Props = {
	open: boolean
	mode: GroupPresetDialogMode
	presets: GroupPreset[]
	currentGroupBy: GroupBy
	labels: GroupSpecLabels
	onClose: () => void
	onSaveReplace: (index: number) => void
	onSaveAdd: () => void
	onDelete: (index: number) => void
}

export function GroupPresetDialog({
	open,
	mode,
	presets,
	currentGroupBy,
	labels,
	onClose,
	onSaveReplace,
	onSaveAdd,
	onDelete,
}: Props) {
	const { t } = useI18n()
	const canAdd = presets.length < MAX_GROUP_PRESETS
	const [action, setAction] = useState<'add' | 'replace'>('add')
	const [slot, setSlot] = useState(0)

	useEffect(() => {
		if (!open) return
		if (mode === 'save') {
			setAction(presets.length === 0 || canAdd ? 'add' : 'replace')
			setSlot(0)
		} else {
			setSlot(0)
		}
	}, [open, mode, presets.length, canAdd])

	const summary = formatGroupBy(currentGroupBy, labels)

	const confirm = () => {
		if (mode === 'delete') {
			if (presets.length === 0) return
			onDelete(slot)
			return
		}
		if (action === 'add') onSaveAdd()
		else onSaveReplace(slot)
	}

	const canConfirm = mode === 'delete'
		? presets.length > 0
		: action === 'add'
		? canAdd && currentGroupBy[0] != null
		: presets.length > 0 && currentGroupBy[0] != null

	return (
		<Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
			<DialogTitle>
				{mode === 'save' ? t.main.groupPresetDialogSaveTitle : t.main.groupPresetDialogDeleteTitle}
			</DialogTitle>
			<DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: 1 }}>
				{mode === 'save' && (
					<Typography variant="body2" color="text.secondary">
						{summary}
					</Typography>
				)}

				{mode === 'save' && (
					<FormControl>
						<RadioGroup
							value={action}
							onChange={(_, value) => setAction(value as 'add' | 'replace')}
						>
							<FormControlLabel
								value="add"
								control={<Radio size="small" />}
								label={t.main.groupPresetAdd}
								disabled={!canAdd}
							/>
							<FormControlLabel
								value="replace"
								control={<Radio size="small" />}
								label={t.main.groupPresetReplace}
								disabled={presets.length === 0}
							/>
						</RadioGroup>
					</FormControl>
				)}

				{((mode === 'save' && action === 'replace') || mode === 'delete') && presets.length > 0 && (
					<FormControl>
						<RadioGroup
							value={String(slot)}
							onChange={(_, value) => setSlot(Number(value))}
						>
							{presets.map((preset, index) => (
								<FormControlLabel
									key={index}
									value={String(index)}
									control={<Radio size="small" />}
									label={`${t.main.groupPresetSlot(index + 1)} — ${formatGroupBy(preset.groupBy, labels)}`}
								/>
							))}
						</RadioGroup>
					</FormControl>
				)}

				{mode === 'save' && !canAdd && action === 'add' && (
					<Typography variant="caption" color="warning.main">
						{t.main.groupPresetFull}
					</Typography>
				)}

				{mode === 'delete' && presets.length === 0 && (
					<Typography variant="body2" color="text.secondary">
						{t.main.groupPresetEmpty}
					</Typography>
				)}
			</DialogContent>
			<DialogActions>
				<Button onClick={onClose}>{t.settings.cancel}</Button>
				<Button
					variant="contained"
					color={mode === 'delete' ? 'error' : 'primary'}
					disabled={!canConfirm}
					onClick={confirm}
				>
					{t.main.groupPresetConfirm}
				</Button>
			</DialogActions>
		</Dialog>
	)
}
