/** True when the event target is a text field — list shortcuts must not fire. */
export function isTextInputTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false
	const tag = target.tagName
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
	if (target.isContentEditable) return true
	return Boolean(target.closest('[contenteditable="true"]'))
}

/**
 * Block list navigation when the user is typing or interacting with overlays
 * (Autocomplete / Select / Menu / Dialog). Safe for caret movement in inputs.
 */
export function shouldIgnoreListNav(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false
	if (isTextInputTarget(target)) return true
	if (
		target.closest(
			'.MuiModal-root, .MuiPopover-root, .MuiMenu-root, .MuiAutocomplete-popper, .MuiAutocomplete-listbox, [role="dialog"]',
		)
	) {
		return true
	}
	return false
}

/** Toolbar / tabs / links — don't steal Space/Enter from them. */
export function isInteractiveChrome(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false
	return Boolean(
		target.closest(
			'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"]',
		),
	)
}

export const LIST_NAV_KEYS = new Set([
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
	'Home',
	'End',
	'PageUp',
	'PageDown',
])

export function isListNavKey(key: string): boolean {
	return LIST_NAV_KEYS.has(key)
}

export function isListActionKey(event: KeyboardEvent): boolean {
	if (event.key === 'Enter' || event.key === 'Escape' || event.key === ' ') return true
	if ((event.metaKey || event.ctrlKey) && (event.key === 'a' || event.key === 'A')) return true
	return false
}

/** Focus list after nav so Enter/Space work without an extra click. */
export function claimListFocus(root: HTMLElement | null): void {
	if (!root) return
	if (document.activeElement === root) return
	if (root.contains(document.activeElement)) return
	root.focus({ preventScroll: true })
}

export function clampIndex(index: number, length: number): number {
	if (length <= 0) return -1
	if (index < 0) return 0
	if (index >= length) return length - 1
	return index
}

export function pageStep(viewportHeight: number, rowHeight: number): number {
	return Math.max(1, Math.floor(viewportHeight / rowHeight) - 1)
}

/**
 * Keep a fixed-height row in the scrollport. No-op if already fully visible.
 * Prefer this over virtualizer.scrollToIndex (avoids reconcile + overscan false negatives).
 */
export function ensureRowVisible(
	scrollEl: HTMLElement | null,
	index: number,
	rowHeight: number,
): void {
	if (!scrollEl || index < 0) return
	const top = index * rowHeight
	const bottom = top + rowHeight
	const viewTop = scrollEl.scrollTop
	const viewBottom = viewTop + scrollEl.clientHeight
	if (top < viewTop) scrollEl.scrollTop = top
	else if (bottom > viewBottom) scrollEl.scrollTop = bottom - scrollEl.clientHeight
}


/** Own key-repeat (browser repeat queues up when UI is slow → keeps moving after keyup). */
export const NAV_REPEAT_DELAY_MS = 400
export const NAV_REPEAT_MS = 45

export type NavHoldController = {
	/** First step immediately; further steps on our timer. Ignores re-entry for same key. */
	start: (key: string, step: () => void) => void
	stop: (key?: string) => void
	stopAll: () => void
}

export function createNavHoldController(): NavHoldController {
	let heldKey: string | null = null
	let delayTimer: number | null = null
	let intervalTimer: number | null = null

	const stopAll = () => {
		if (delayTimer != null) window.clearTimeout(delayTimer)
		if (intervalTimer != null) window.clearInterval(intervalTimer)
		delayTimer = null
		intervalTimer = null
		heldKey = null
	}

	return {
		start(key, step) {
			if (heldKey === key) return
			stopAll()
			heldKey = key
			step()
			delayTimer = window.setTimeout(() => {
				delayTimer = null
				intervalTimer = window.setInterval(() => {
					if (heldKey !== key) return
					step()
				}, NAV_REPEAT_MS)
			}, NAV_REPEAT_DELAY_MS)
		},
		stop(key) {
			if (key != null && heldKey !== key) return
			stopAll()
		},
		stopAll,
	}
}

/** Full-row cursor: primary outline + soft white inward glow. */
export function listCursorRing(primaryMain: string): string {
	return `inset 0 0 0 1.5px ${primaryMain}, inset 0 0 10px 1px rgba(255, 255, 255, 0.4)`
}

