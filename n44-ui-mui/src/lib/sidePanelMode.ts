export type SidePanelMode = 'info' | 'filters' | 'selection' | 'grouping'

const STORAGE_KEY = 'n44.sidePanel.mode'

const DEFAULT_MODE: SidePanelMode = 'info'

const MODES: ReadonlySet<string> = new Set(['info', 'filters', 'selection', 'grouping'])

export function loadSidePanelMode(): SidePanelMode {
	try {
		const raw = localStorage.getItem(STORAGE_KEY)
		if (raw && MODES.has(raw)) return raw as SidePanelMode
		return DEFAULT_MODE
	} catch {
		return DEFAULT_MODE
	}
}

export function saveSidePanelMode(mode: SidePanelMode): void {
	try {
		localStorage.setItem(STORAGE_KEY, mode)
	} catch {
		// ignore quota / private mode
	}
}
