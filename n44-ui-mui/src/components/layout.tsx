import { Box, Paper, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'

export const FullHeightColumn = styled(Box)({
	height: '100%',
	minHeight: 0,
	display: 'flex',
	flexDirection: 'column',
})

export const ScreenContent = styled(FullHeightColumn)(({ theme }) => ({
	width: '100%',
	maxWidth: 960,
	margin: '0 auto',
	padding: theme.spacing(6),
	gap: theme.spacing(4),
}))

export const Row = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	gap: theme.spacing(2),
	minWidth: 0,
}))

export const Panel = styled(Paper)(({ theme }) => ({
	border: `1px solid ${theme.palette.divider}`,
	borderRadius: theme.shape.borderRadius,
	backgroundColor: theme.palette.background.paper,
}))

export const TruncatedText = styled(Typography)({
	minWidth: 0,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
	whiteSpace: 'nowrap',
})

export const MonoText = styled(Typography)({
	fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
	overflowWrap: 'anywhere',
	wordBreak: 'break-word',
	whiteSpace: 'pre-wrap',
})

export const StatusDot = styled('span', {
	shouldForwardProp: (prop) => prop !== 'online',
})<{ online: boolean }>(({ theme, online }) => ({
	width: 8,
	height: 8,
	borderRadius: '50%',
	flexShrink: 0,
	backgroundColor: online ? theme.palette.success.main : theme.palette.text.disabled,
}))
