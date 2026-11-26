import { createTheme } from '@mui/material/styles'

export const theme = createTheme({
	spacing: 4,
	palette: {
		mode: 'light',
		background: {
			default: '#f5f5f5',
			paper: '#ffffff',
		},
	},
	shape: {
		borderRadius: 4,
	},
	typography: {
		fontSize: 14,
		fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
		button: {
			fontSize: '0.875rem',
			textTransform: 'none',
		},
	},
	components: {
		MuiAlert: {
			defaultProps: {
				variant: 'outlined',
			},
			styleOverrides: {
				root: {
					paddingTop: 2,
					paddingBottom: 2,
				},
				message: {
					paddingTop: 4,
					paddingBottom: 4,
				},
			},
		},
		MuiAutocomplete: {
			defaultProps: {
				size: 'small',
			},
		},
		MuiButton: {
			defaultProps: {
				size: 'small',
				disableElevation: true,
			},
			styleOverrides: {
				root: {
					minHeight: 32,
					paddingTop: 3,
					paddingBottom: 3,
				},
			},
		},
		MuiCheckbox: {
			defaultProps: {
				size: 'small',
			},
			styleOverrides: {
				root: {
					padding: 4,
				},
			},
		},
		MuiChip: {
			defaultProps: {
				size: 'small',
			},
			styleOverrides: {
				root: {
					height: 24,
				},
			},
		},
		MuiDialog: {
			defaultProps: {
				fullWidth: true,
				maxWidth: 'sm',
			},
		},
		MuiDialogActions: {
			styleOverrides: {
				root: {
					padding: '8px 16px 12px',
				},
			},
		},
		MuiDialogContent: {
			styleOverrides: {
				root: {
					padding: '8px 16px',
				},
			},
		},
		MuiDialogTitle: {
			styleOverrides: {
				root: {
					padding: '12px 16px 8px',
					fontSize: '1rem',
					fontWeight: 600,
				},
			},
		},
		MuiFormControl: {
			defaultProps: {
				size: 'small',
			},
		},
		MuiIconButton: {
			defaultProps: {
				size: 'small',
			},
			styleOverrides: {
				root: {
					width: 32,
					height: 32,
					padding: 4,
				},
			},
		},
		MuiInputBase: {
			styleOverrides: {
				root: {
					fontSize: '0.875rem',
				},
			},
		},
		MuiLinearProgress: {
			styleOverrides: {
				root: {
					height: 4,
				},
			},
		},
		MuiMenuItem: {
			styleOverrides: {
				root: {
					minHeight: 32,
					fontSize: '0.875rem',
				},
			},
		},
		MuiSelect: {
			defaultProps: {
				size: 'small',
			},
			styleOverrides: {
				select: {
					minHeight: 32,
					boxSizing: 'border-box',
				},
			},
		},
		MuiPaper: {
			defaultProps: {
				elevation: 0,
			},
		},
		MuiTab: {
			styleOverrides: {
				root: {
					minHeight: 32,
					padding: '4px 8px',
					fontSize: '0.8125rem',
					textTransform: 'none',
				},
			},
		},
		MuiTable: {
			defaultProps: {
				size: 'small',
			},
		},
		MuiTableCell: {
			styleOverrides: {
				root: {
					height: 32,
					padding: '4px 8px',
					fontSize: '0.8125rem',
				},
				head: {
					fontWeight: 600,
					backgroundColor: '#f5f5f5',
				},
			},
		},
		MuiTextField: {
			defaultProps: {
				size: 'small',
			},
		},
		MuiToggleButton: {
			styleOverrides: {
				root: {
					minHeight: 32,
					padding: '3px 10px',
					fontSize: '0.8125rem',
					textTransform: 'none',
				},
			},
		},
		MuiToolbar: {
			defaultProps: {
				variant: 'dense',
			},
			styleOverrides: {
				root: {
					minHeight: '40px !important',
					paddingLeft: '8px !important',
					paddingRight: '8px !important',
					gap: 4,
				},
			},
		},
		MuiTooltip: {
			defaultProps: {
				arrow: true,
			},
		},
	},
})
