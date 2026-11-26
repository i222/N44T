import FilterAltOffOutlined from '@mui/icons-material/FilterAltOffOutlined'
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined'
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined'
import { Box, IconButton, Tooltip, Typography } from '@mui/material'
import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { useI18n } from 'n44-ui-core'

const Root = styled(Box)(({ theme }) => ({
	flexShrink: 0,
	display: 'flex',
	flexWrap: 'wrap',
	alignItems: 'center',
	gap: theme.spacing(2.5),
	padding: theme.spacing(0.75, 2),
	borderTop: `1px solid ${theme.palette.divider}`,
	backgroundColor: theme.palette.background.paper,
	color: theme.palette.text.secondary,
	fontSize: 13,
}))

const Group = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	flexWrap: 'wrap',
	alignItems: 'center',
	gap: theme.spacing(1.25),
}))

const Item = styled(Typography)({
	fontSize: 13,
	color: 'inherit',
	whiteSpace: 'nowrap',
})

const DbName = styled(Item)({
	maxWidth: 240,
	overflow: 'hidden',
	textOverflow: 'ellipsis',
})

const Value = styled('span')(({ theme }) => ({
	fontWeight: 700,
	color: theme.palette.text.primary,
}))

const Micro = styled(Box)(({ theme }) => ({
	display: 'inline-flex',
	alignItems: 'center',
	gap: theme.spacing(0.25),
}))

function Metric({ label, value }: { label: string; value: ReactNode }) {
	return (
		<Item>
			{label}: <Value>{value}</Value>
		</Item>
	)
}

type Props = {
	dbName: string
	total: number
	visible: number
	selected: number
	filtersApplied: number
	hiddenCount: number
	hideEnabled: boolean
	onResetFilters: () => void
	onToggleHide: () => void
}

export function MainFooter({
	dbName,
	total,
	visible,
	selected,
	filtersApplied,
	hiddenCount,
	hideEnabled,
	onResetFilters,
	onToggleHide,
}: Props) {
	const { t } = useI18n()
	return (
		<Root>
			<Group>
				<DbName title={dbName}>
					{t.main.footerDbLabel}: <Value>{dbName}</Value>
				</DbName>
			</Group>
			<Group>
				<Metric label={t.main.footerTotalLabel} value={total} />
				<Metric label={t.main.footerVisibleLabel} value={visible} />
				<Metric label={t.main.footerSelectedLabel} value={selected} />
			</Group>
			<Group>
				<Micro>
					<Metric label={t.main.footerFiltersAppliedLabel} value={filtersApplied} />
					<Tooltip title={t.main.footerFiltersReset}>
						<span>
							<IconButton
								size="small"
								aria-label={t.main.footerFiltersResetAria}
								disabled={filtersApplied === 0}
								onClick={onResetFilters}
							>
								<FilterAltOffOutlined fontSize="small" />
							</IconButton>
						</span>
					</Tooltip>
				</Micro>
			</Group>
			<Group>
				<Micro>
					<Metric label={t.main.footerHiddenLabel} value={hiddenCount} />
					<Tooltip title={hideEnabled ? t.main.footerHideShow : t.main.footerHideEnable}>
						<IconButton
							size="small"
							aria-label={t.main.footerHideToggleAria}
							onClick={onToggleHide}
							color={hideEnabled ? 'primary' : 'default'}
						>
							{hideEnabled
								? <VisibilityOffOutlined fontSize="small" />
								: <VisibilityOutlined fontSize="small" />}
						</IconButton>
					</Tooltip>
				</Micro>
			</Group>
		</Root>
	)
}
