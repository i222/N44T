import { Button, makeStyles, Text, Title3, tokens } from '@fluentui/react-components'
import { useI18n } from 'n44-ui-core'

const useStyles = makeStyles({
	root: {
		height: '100%',
		padding: '24px 28px',
		display: 'flex',
		flexDirection: 'column',
		gap: '12px',
		maxWidth: '720px',
	},
	card: {
		padding: '12px 14px',
		backgroundColor: tokens.colorNeutralBackground1,
		border: `1px solid ${tokens.colorNeutralStroke2}`,
		borderRadius: tokens.borderRadiusMedium,
		display: 'flex',
		flexDirection: 'column',
		gap: '6px',
	},
	mono: {
		fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
		fontSize: '13px',
		whiteSpace: 'pre-wrap',
	},
})

type Props = {
	onBack: () => void
}

/** Settings editor is implemented in the MUI kit; Fluent shows a short summary. */
export function SettingsScreen({ onBack }: Props) {
	const styles = useStyles()
	const { t } = useI18n()

	return (
		<div className={styles.root}>
			<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
				<Title3>{t.settings.title}</Title3>
				<Button onClick={onBack}>{t.settings.back}</Button>
			</div>
			<div className={styles.card}>
				<Text>{t.settings.persistHint}</Text>
				<Text>{t.settings.fullHashThreshold(100)}</Text>
			</div>
			<div className={styles.card}>
				<Text weight="semibold">{t.settings.dbSessionTitle}</Text>
				<Text>{t.settings.dbSessionBody}</Text>
			</div>
		</div>
	)
}
