import type { AFileInfoEntry } from './dbApi'
import type { Locale } from './i18n'

export type MetadataSectionName = 'exif' | 'track' | 'audio' | 'pdf' | 'png_text'

export type MetadataSectionDefinition = {
	name: MetadataSectionName
	fields: readonly string[]
}

export const METADATA_SECTIONS: readonly MetadataSectionDefinition[] = [
	{
		name: 'exif',
		fields: [
			'width',
			'height',
			'orientation',
			'make',
			'model',
			'lens_model',
			'artist',
			'software',
			'captured_at',
			'gps',
			'has_embedded_track',
		],
	},
	{
		name: 'track',
		fields: ['width', 'height', 'duration_ms', 'make', 'model', 'software', 'author', 'created_at', 'gps'],
	},
	{
		name: 'audio',
		fields: [
			'duration_ms',
			'sample_rate',
			'channels',
			'bit_depth',
			'bitrate_kbps',
			'title',
			'artist',
			'album',
			'genre',
			'track',
			'disk',
			'comment',
			'date',
		],
	},
	{
		name: 'pdf',
		fields: [
			'title',
			'author',
			'subject',
			'keywords',
			'creator',
			'producer',
			'created',
			'modified',
			'page_count',
			'pdf_version',
			'encrypted',
		],
	},
	{
		name: 'png_text',
		fields: ['title', 'author', 'description', 'comment', 'software', 'copyright', 'created_at', 'source'],
	},
] as const

const RU_LABELS: Record<string, string> = {
	width: 'Ширина',
	height: 'Высота',
	orientation: 'Ориентация',
	make: 'Производитель',
	model: 'Модель',
	lens_model: 'Объектив',
	software: 'ПО',
	captured_at: 'Дата съёмки',
	gps: 'GPS',
	has_embedded_track: 'Встроенный трек',
	duration_ms: 'Длительность',
	author: 'Автор',
	created_at: 'Дата создания',
	sample_rate: 'Частота дискретизации',
	channels: 'Каналы',
	bit_depth: 'Разрядность',
	bitrate_kbps: 'Битрейт',
	title: 'Название',
	artist: 'Исполнитель',
	album: 'Альбом',
	genre: 'Жанр',
	track: 'Номер трека',
	disk: 'Номер диска',
	comment: 'Комментарий',
	date: 'Дата',
	subject: 'Тема',
	keywords: 'Ключевые слова',
	creator: 'Создатель',
	producer: 'Программа создания',
	created: 'Создан',
	modified: 'Изменён',
	page_count: 'Страницы',
	pdf_version: 'Версия PDF',
	encrypted: 'Зашифрован',
	description: 'Описание',
	copyright: 'Авторские права',
	source: 'Источник',
	gps_lat: 'Широта',
	gps_lon: 'Долгота',
	gps_alt: 'Высота',
}

const EN_LABELS: Record<string, string> = {
	width: 'Width',
	height: 'Height',
	orientation: 'Orientation',
	make: 'Make',
	model: 'Model',
	lens_model: 'Lens model',
	software: 'Software',
	captured_at: 'Captured',
	gps: 'GPS',
	has_embedded_track: 'Embedded track',
	duration_ms: 'Duration',
	author: 'Author',
	created_at: 'Created',
	sample_rate: 'Sample rate',
	channels: 'Channels',
	bit_depth: 'Bit depth',
	bitrate_kbps: 'Bitrate',
	title: 'Title',
	artist: 'Artist',
	album: 'Album',
	genre: 'Genre',
	track: 'Track number',
	disk: 'Disk number',
	comment: 'Comment',
	date: 'Date',
	subject: 'Subject',
	keywords: 'Keywords',
	creator: 'Creator',
	producer: 'Producer',
	created: 'Created',
	modified: 'Modified',
	page_count: 'Pages',
	pdf_version: 'PDF version',
	encrypted: 'Encrypted',
	description: 'Description',
	copyright: 'Copyright',
	source: 'Source',
	gps_lat: 'Latitude',
	gps_lon: 'Longitude',
	gps_alt: 'Altitude',
}

const RU_SECTION_FIELD_LABELS: Record<string, string> = {
	'exif.artist': 'Автор',
}

const EN_SECTION_FIELD_LABELS: Record<string, string> = {
	'exif.artist': 'Artist',
}

const DATE_KEYS = new Set([
	'exif_captured_at',
	'track_created_at',
	'audio_date',
	'pdf_created',
	'pdf_modified',
	'png_text_created_at',
])

function splitMetadataKey(key: string): { section: MetadataSectionName; field: string } | null {
	for (const { name, fields } of METADATA_SECTIONS) {
		const prefix = `${name}_`
		if (!key.startsWith(prefix)) continue
		const field = key.slice(prefix.length)
		const allowed = fields.includes(field)
			|| (fields.includes('gps') && ['gps_lat', 'gps_lon', 'gps_alt'].includes(field))
		return allowed ? { section: name, field } : null
	}
	return null
}

export function metadataSectionLabel(section: MetadataSectionName): string {
	if (section === 'png_text') return 'PNG text'
	return section.toUpperCase()
}

export function metadataFieldLabel(field: string, locale: Locale, section?: MetadataSectionName): string {
	const sectionLabel = section
		? (locale === 'ru' ? RU_SECTION_FIELD_LABELS : EN_SECTION_FIELD_LABELS)[`${section}.${field}`]
		: undefined
	return sectionLabel ?? (locale === 'ru' ? RU_LABELS : EN_LABELS)[field] ?? field
}

export function metadataInfoLabel(key: string, locale: Locale): string | null {
	const parsed = splitMetadataKey(key)
	if (!parsed) return null
	return `${metadataSectionLabel(parsed.section)} · ${metadataFieldLabel(parsed.field, locale, parsed.section)}`
}

export function formatMetadataInfo(entry: AFileInfoEntry, locale: Locale): string | null {
	const parsed = splitMetadataKey(entry.key)
	if (!parsed) return null
	const number = entry.val_number
	const yes = locale === 'ru' ? 'Да' : 'Yes'
	const no = locale === 'ru' ? 'Нет' : 'No'

	if (DATE_KEYS.has(entry.key) && entry.val_date != null) {
		return new Date(entry.val_date * 1000).toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US')
	}
	if (entry.val_bool != null) return entry.val_bool ? yes : no
	if (entry.val_string != null) return entry.val_string
	if (number == null) return null

	if (parsed.field === 'duration_ms') return formatDuration(number)
	if (parsed.field === 'gps_lat') return `${Math.abs(number).toFixed(6)}° ${number >= 0 ? 'N' : 'S'}`
	if (parsed.field === 'gps_lon') return `${Math.abs(number).toFixed(6)}° ${number >= 0 ? 'E' : 'W'}`
	if (parsed.field === 'gps_alt') return `${formatNumber(number, locale)} ${locale === 'ru' ? 'м' : 'm'}`
	if (parsed.field === 'width' || parsed.field === 'height') {
		return `${formatNumber(number, locale)} ${locale === 'ru' ? 'пкс' : 'px'}`
	}
	if (parsed.field === 'sample_rate') {
		return number >= 1000
			? `${formatNumber(number / 1000, locale)} ${locale === 'ru' ? 'кГц' : 'kHz'}`
			: `${formatNumber(number, locale)} ${locale === 'ru' ? 'Гц' : 'Hz'}`
	}
	if (parsed.field === 'bitrate_kbps') return `${formatNumber(number, locale)} ${locale === 'ru' ? 'кбит/с' : 'kbps'}`
	if (parsed.field === 'bit_depth') return `${formatNumber(number, locale)} ${locale === 'ru' ? 'бит' : 'bit'}`
	return formatNumber(number, locale)
}

function formatDuration(milliseconds: number): string {
	const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
	const hours = Math.floor(totalSeconds / 3600)
	const minutes = Math.floor((totalSeconds % 3600) / 60)
	const seconds = totalSeconds % 60
	return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':')
}

function formatNumber(value: number, locale: Locale): string {
	return value.toLocaleString(locale === 'ru' ? 'ru-RU' : 'en-US', { maximumFractionDigits: 6 })
}
