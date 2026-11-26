import { Box, Link as MuiLink } from '@mui/material'
import { styled } from '@mui/material/styles'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const Root = styled(Box)(({ theme }) => ({
	flex: 1,
	minHeight: 0,
	overflow: 'auto',
	padding: theme.spacing(1.25, 1.5),
	backgroundColor: theme.palette.mode === 'dark'
		? theme.palette.grey[900]
		: theme.palette.grey[50],
	borderRadius: theme.shape.borderRadius,
	border: `1px solid ${theme.palette.divider}`,
	boxSizing: 'border-box',
	fontSize: theme.typography.pxToRem(13),
	lineHeight: 1.55,
	color: theme.palette.text.primary,
	'& h1, & h2, & h3, & h4, & h5, & h6': {
		margin: theme.spacing(1.25, 0, 0.75),
		fontWeight: 600,
		lineHeight: 1.3,
		color: theme.palette.text.primary,
	},
	'& h1': { fontSize: theme.typography.pxToRem(20) },
	'& h2': { fontSize: theme.typography.pxToRem(17) },
	'& h3': { fontSize: theme.typography.pxToRem(15) },
	'& h4, & h5, & h6': { fontSize: theme.typography.pxToRem(13) },
	'& p': {
		margin: theme.spacing(0, 0, 1),
	},
	'& ul, & ol': {
		margin: theme.spacing(0, 0, 1),
		paddingLeft: theme.spacing(2.5),
	},
	'& li': {
		marginBottom: theme.spacing(0.25),
	},
	'& blockquote': {
		margin: theme.spacing(0, 0, 1),
		paddingLeft: theme.spacing(1.5),
		borderLeft: `3px solid ${theme.palette.divider}`,
		color: theme.palette.text.secondary,
	},
	'& hr': {
		border: 'none',
		borderTop: `1px solid ${theme.palette.divider}`,
		margin: theme.spacing(1.5, 0),
	},
	'& table': {
		borderCollapse: 'collapse',
		width: '100%',
		marginBottom: theme.spacing(1),
		fontSize: theme.typography.pxToRem(12),
	},
	'& th, & td': {
		border: `1px solid ${theme.palette.divider}`,
		padding: theme.spacing(0.5, 0.75),
		textAlign: 'left',
		verticalAlign: 'top',
	},
	'& th': {
		backgroundColor: theme.palette.action.hover,
		fontWeight: 600,
	},
	'& code': {
		fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
		fontSize: '0.92em',
		padding: '0.1em 0.35em',
		borderRadius: 4,
		backgroundColor: theme.palette.action.selected,
	},
	'& pre': {
		margin: theme.spacing(0, 0, 1),
		padding: theme.spacing(1, 1.25),
		overflow: 'auto',
		borderRadius: theme.shape.borderRadius,
		backgroundColor: theme.palette.mode === 'dark'
			? theme.palette.grey[800]
			: theme.palette.grey[100],
		border: `1px solid ${theme.palette.divider}`,
	},
	'& pre code': {
		padding: 0,
		backgroundColor: 'transparent',
		fontSize: theme.typography.pxToRem(12),
		lineHeight: 1.5,
	},
	'& img': {
		maxWidth: '100%',
		height: 'auto',
	},
	'& a': {
		overflowWrap: 'anywhere',
	},
}))

type Props = {
	markdown: string
	/** Stretch to fill parent (fullscreen / tab pane). */
	fill?: boolean
}

/** Rendered Markdown preview (GFM tables/lists). Raw HTML disabled. Copy still uses source MD. */
export function PdfMarkdownView({ markdown, fill = false }: Props) {
	return (
		<Root sx={fill ? { height: '100%', borderRadius: 0, border: 'none' } : undefined}>
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				components={{
					a: ({ href, children }) => (
						<MuiLink
							href={href}
							target="_blank"
							rel="noopener noreferrer"
							underline="hover"
						>
							{children}
						</MuiLink>
					),
				}}
			>
				{markdown}
			</ReactMarkdown>
		</Root>
	)
}
