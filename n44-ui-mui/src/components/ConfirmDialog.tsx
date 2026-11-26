import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import {
	Button,
	Dialog,
	DialogActions,
	DialogContent,
	DialogTitle,
	type DialogProps,
	Typography,
} from '@mui/material'
import type { ReactNode } from 'react'

type Props = {
	open: boolean
	title: string
	message: ReactNode
	icon?: ReactNode
	confirmText: string
	cancelText: string
	confirmColor?: 'primary' | 'error' | 'warning'
	loading?: boolean
	onClose: () => void
	onConfirm: () => void | Promise<void>
	maxWidth?: DialogProps['maxWidth']
}

export function ConfirmDialog({
	open,
	title,
	message,
	icon = <WarningAmberOutlinedIcon color="warning" />,
	confirmText,
	cancelText,
	confirmColor = 'primary',
	loading = false,
	onClose,
	onConfirm,
	maxWidth = 'xs',
}: Props) {
	return (
		<Dialog open={open} onClose={loading ? undefined : onClose} maxWidth={maxWidth} fullWidth>
			<DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
				{icon}
				<span>{title}</span>
			</DialogTitle>
			<DialogContent>
				{typeof message === 'string' ? <Typography variant="body2">{message}</Typography> : message}
			</DialogContent>
			<DialogActions>
				<Button onClick={onClose} disabled={loading}>
					{cancelText}
				</Button>
				<Button
					variant="contained"
					color={confirmColor}
					disabled={loading}
					onClick={() => void onConfirm()}
				>
					{confirmText}
				</Button>
			</DialogActions>
		</Dialog>
	)
}
