/** Extension from file name (lower-case), without leading dot. */
export function fileExtension(name: string): string | null {
	const i = name.lastIndexOf('.')
	if (i <= 0 || i === name.length - 1) return null
	return name.slice(i + 1).toLowerCase()
}
