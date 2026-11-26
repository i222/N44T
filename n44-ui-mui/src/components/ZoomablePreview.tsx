import { Box } from '@mui/material'
import { styled } from '@mui/material/styles'
import { useEffect, useRef, useState } from 'react'

const MIN_SCALE = 0.25
const MAX_SCALE = 8

const Viewport = styled(Box)({
	width: '100%',
	height: '100%',
	minHeight: 0,
	overflow: 'auto',
	overscrollBehavior: 'contain',
	touchAction: 'pan-x pan-y',
	cursor: 'zoom-in',
	userSelect: 'none',
})

const Stage = styled('div')({
	display: 'flex',
	alignItems: 'center',
	justifyContent: 'center',
	minHeight: '100%',
	boxSizing: 'border-box',
	padding: 12,
	margin: '0 auto',
})

const Image = styled('img')({
	display: 'block',
	width: '100%',
	height: 'auto',
	pointerEvents: 'none',
})

type GestureEventLike = Event & { scale: number }

type Props = {
	src: string
	alt: string
	onError?: () => void
}

export function ZoomablePreview({ src, alt, onError }: Props) {
	const viewportRef = useRef<HTMLDivElement>(null)
	const scaleRef = useRef(1)
	const gestureBaseRef = useRef(1)
	const [scale, setScale] = useState(1)

	const setScaleKeepPoint = (nextScale: number, clientX: number, clientY: number) => {
		const el = viewportRef.current
		const prev = scaleRef.current
		const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
		if (!el || clamped === prev) {
			scaleRef.current = clamped
			setScale(clamped)
			return
		}

		const rect = el.getBoundingClientRect()
		const offsetX = clientX - rect.left + el.scrollLeft
		const offsetY = clientY - rect.top + el.scrollTop
		const ratio = clamped / prev

		scaleRef.current = clamped
		setScale(clamped)

		requestAnimationFrame(() => {
			const node = viewportRef.current
			if (!node) return
			node.scrollLeft = offsetX * ratio - (clientX - rect.left)
			node.scrollTop = offsetY * ratio - (clientY - rect.top)
		})
	}

	const reset = () => {
		scaleRef.current = 1
		setScale(1)
		const el = viewportRef.current
		if (el) {
			el.scrollTop = 0
			el.scrollLeft = 0
		}
	}

	useEffect(() => {
		reset()
	}, [src])

	useEffect(() => {
		const el = viewportRef.current
		if (!el) return

		const onWheel = (event: WheelEvent) => {
			if (!(event.ctrlKey || event.metaKey)) return
			event.preventDefault()
			const factor = Math.exp(-event.deltaY * 0.01)
			setScaleKeepPoint(scaleRef.current * factor, event.clientX, event.clientY)
		}

		const onGestureStart = (event: Event) => {
			event.preventDefault()
			gestureBaseRef.current = scaleRef.current
		}

		const onGestureChange = (event: Event) => {
			event.preventDefault()
			const scaleDelta = (event as GestureEventLike).scale
			if (!Number.isFinite(scaleDelta) || scaleDelta <= 0) return
			const rect = el.getBoundingClientRect()
			setScaleKeepPoint(
				gestureBaseRef.current * scaleDelta,
				rect.left + rect.width / 2,
				rect.top + rect.height / 2,
			)
		}

		const onGestureEnd = (event: Event) => {
			event.preventDefault()
		}

		el.addEventListener('wheel', onWheel, { passive: false })
		el.addEventListener('gesturestart', onGestureStart)
		el.addEventListener('gesturechange', onGestureChange)
		el.addEventListener('gestureend', onGestureEnd)

		return () => {
			el.removeEventListener('wheel', onWheel)
			el.removeEventListener('gesturestart', onGestureStart)
			el.removeEventListener('gesturechange', onGestureChange)
			el.removeEventListener('gestureend', onGestureEnd)
		}
	}, [])

	return (
		<Viewport
			ref={viewportRef}
			sx={{ cursor: scale === 1 ? 'zoom-in' : 'default' }}
			onDoubleClick={reset}
		>
			<Stage style={{ width: `${scale * 100}%` }}>
				<Image src={src} alt={alt} draggable={false} onError={onError} />
			</Stage>
		</Viewport>
	)
}
