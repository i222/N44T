import { Box, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'
import type { ElementType, ReactNode } from 'react'

const Root = styled(Box, {
	shouldForwardProp: (prop) => prop !== 'fill',
})<{ fill?: boolean }>(({ theme, fill }) => ({
	display: 'flex',
	flexDirection: 'column',
	alignItems: 'center',
	justifyContent: 'center',
	gap: theme.spacing(1),
	...(fill
		? {
			flex: 1,
			alignSelf: 'stretch',
			minHeight: 0,
			width: '100%',
		}
		: {
			minHeight: 140,
		}),
	padding: theme.spacing(2),
	textAlign: 'center',
	color: theme.palette.text.secondary,
	boxSizing: 'border-box',
}))

const IconWrap = styled(Box)(({ theme }) => ({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	color: theme.palette.text.disabled,
	'& .MuiSvgIcon-root': {
		fontSize: 36,
	},
}))

type Props = {
	icon: ElementType
	message: ReactNode
	/** Stretch to fill parent flex area and center vertically */
	fill?: boolean
}

export function EmptyTabPlaceholder({ icon: Icon, message, fill = false }: Props) {
	return (
		<Root fill={fill}>
			<IconWrap>
				<Icon aria-hidden />
			</IconWrap>
			<Typography variant="body2" color="text.secondary">
				{message}
			</Typography>
		</Root>
	)
}
