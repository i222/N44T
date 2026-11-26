import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined'
import { Box, IconButton, Tooltip } from '@mui/material'
import { styled } from '@mui/material/styles'
import { copyText } from 'n44-ui-core'
import { type ReactNode, useMemo } from 'react'

const JsonRoot = styled(Box)(({ theme }) => ({
	position: 'relative',
	borderRadius: theme.shape.borderRadius,
	border: `1px solid ${theme.palette.divider}`,
	backgroundColor: theme.palette.mode === 'dark'
		? theme.palette.grey[900]
		: theme.palette.grey[50],
	overflow: 'hidden',
}))

const CopyButtonWrap = styled(Box)(({ theme }) => ({
	position: 'absolute',
	top: theme.spacing(0.5),
	right: theme.spacing(0.5),
	zIndex: 1,
}))

const JsonPre = styled('pre')(({ theme }) => ({
	margin: 0,
	padding: theme.spacing(1.25, 1.5),
	paddingTop: theme.spacing(3),
	fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
	fontSize: theme.typography.pxToRem(12),
	lineHeight: 1.55,
	overflow: 'auto',
	maxHeight: 480,
	whiteSpace: 'pre',
	color: theme.palette.text.primary,
}))

const JsonLine = styled('div')({
	width: 'max-content',
	maxWidth: '2048ch',
	whiteSpace: 'pre-wrap',
	overflowWrap: 'anywhere',
})

const Key = styled('span')(({ theme }) => ({
	color: theme.palette.mode === 'dark' ? '#79c0ff' : '#0550ae',
}))

const StringVal = styled('span')(({ theme }) => ({
	color: theme.palette.mode === 'dark' ? '#a5d6ff' : '#0a3069',
}))

const NumberVal = styled('span')(({ theme }) => ({
	color: theme.palette.mode === 'dark' ? '#ffa657' : '#953800',
}))

const BoolVal = styled('span')(({ theme }) => ({
	color: theme.palette.mode === 'dark' ? '#ff7b72' : '#cf222e',
}))

const NullVal = styled('span')(({ theme }) => ({
	color: theme.palette.text.disabled,
	fontStyle: 'italic',
}))

const Punct = styled('span')(({ theme }) => ({
	color: theme.palette.text.secondary,
}))

function highlightJsonLine(line: string): ReactNode {
	const keyMatch = line.match(/^(\s*)"([^"\\]*(?:\\.[^"\\]*)*)"(:\s*)?/)
	if (keyMatch) {
		const [, indent, key, colon] = keyMatch
		const rest = line.slice(keyMatch[0].length)
		return (
			<>
				{indent}
				<Punct>&quot;</Punct>
				<Key>{key}</Key>
				<Punct>&quot;</Punct>
				{colon ? <Punct>{colon}</Punct> : null}
				{highlightJsonValue(rest)}
			</>
		)
	}
	return highlightJsonValue(line)
}

function highlightJsonValue(value: string): ReactNode {
	const trimmed = value.trimStart()
	const indent = value.slice(0, value.length - trimmed.length)

	if (trimmed.startsWith('"')) {
		const end = trimmed.lastIndexOf('"')
		const str = end > 0 ? trimmed.slice(0, end + 1) : trimmed
		const tail = trimmed.slice(str.length)
		return (
			<>
				{indent}
				<StringVal>{str}</StringVal>
				{tail ? <Punct>{tail}</Punct> : null}
			</>
		)
	}

	if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed.replace(/[,[\]{}]/g, ''))) {
		const numMatch = trimmed.match(/^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(.*)$/s)
		if (numMatch) {
			return (
				<>
					{indent}
					<NumberVal>{numMatch[1]}</NumberVal>
					{numMatch[2] ? <Punct>{numMatch[2]}</Punct> : null}
				</>
			)
		}
	}

	if (trimmed.startsWith('true') || trimmed.startsWith('false')) {
		const boolMatch = trimmed.match(/^(true|false)(.*)$/s)
		if (boolMatch) {
			return (
				<>
					{indent}
					<BoolVal>{boolMatch[1]}</BoolVal>
					{boolMatch[2] ? <Punct>{boolMatch[2]}</Punct> : null}
				</>
			)
		}
	}

	if (trimmed.startsWith('null')) {
		const nullMatch = trimmed.match(/^(null)(.*)$/s)
		if (nullMatch) {
			return (
				<>
					{indent}
					<NullVal>null</NullVal>
					{nullMatch[2] ? <Punct>{nullMatch[2]}</Punct> : null}
				</>
			)
		}
	}

	return <Punct>{value}</Punct>
}

export type AFileJsonViewProps = {
	data: unknown
	copyLabel: string
	copyTooltip: string
}

export function AFileJsonView({ data, copyLabel, copyTooltip }: AFileJsonViewProps) {
	const json = useMemo(() => JSON.stringify(data, null, 2), [data])
	const lines = useMemo(() => json.split('\n'), [json])

	return (
		<JsonRoot>
			<CopyButtonWrap>
				<Tooltip title={copyTooltip}>
					<IconButton
						size="small"
						aria-label={copyLabel}
						onClick={() => void copyText(json)}
					>
						<ContentCopyOutlined fontSize="small" />
					</IconButton>
				</Tooltip>
			</CopyButtonWrap>
			<JsonPre>
				{lines.map((line, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: stable line order for static JSON
					<JsonLine key={index}>
						{highlightJsonLine(line)}
					</JsonLine>
				))}
			</JsonPre>
		</JsonRoot>
	)
}
