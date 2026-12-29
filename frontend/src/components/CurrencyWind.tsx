import { useEffect, useRef } from 'react'

type FloatingNote = {
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  angularVelocity: number
  width: number
  height: number
  phase: number
  age: number
  lifetime: number
  gravity: number
  horizontalDrag: number
  verticalDrag: number
  maxFallSpeed: number
  swayStrength: number
  swaySpeed: number
  flutterSpeed: number
  liftStrength: number
  spinDrag: number
  spinWobble: number
}

const MAX_NOTES = 24

export default function CurrencyWind() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    const notes: FloatingNote[] = []
    const dollarImage = new Image()
    let width = 0
    let height = 0
    let frame = 0
    let previousPointer: { x: number; y: number; time: number } | undefined
    let lastSpawn = 0
    let lastFrameTime = 0
    let windX = 0
    let windY = 0
    let windAt = 0

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = width * ratio
      canvas.height = height * ratio
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
    }

    const addNotes = (x: number, y: number, count: number) => {
      for (let index = 0; index < count; index += 1) {
        if (notes.length >= MAX_NOTES) notes.shift()
        const noteWidth = 165 + Math.random() * 45
        notes.push({
          x: x + (Math.random() - 0.5) * 28,
          y: y + (Math.random() - 0.5) * 18,
          vx: windX * 0.35 + (Math.random() - 0.5) * 1.4,
          vy: windY * 0.35 + (Math.random() - 0.5) * 1.2,
          angle: (Math.random() - 0.5) * 0.7,
          angularVelocity: (Math.random() < 0.5 ? -1 : 1) * (0.045 + Math.random() * 0.05),
          width: noteWidth,
          height: noteWidth * 294 / 678,
          phase: Math.random() * Math.PI * 2,
          age: 0,
          lifetime: 420 + Math.random() * 120,
          gravity: 0.08 + Math.random() * 0.08,
          horizontalDrag: 0.992 + Math.random() * 0.006,
          verticalDrag: 0.997 + Math.random() * 0.0025,
          maxFallSpeed: 3.2 + Math.random() * 2.6,
          swayStrength: 0.015 + Math.random() * 0.07,
          swaySpeed: 0.025 + Math.random() * 0.05,
          flutterSpeed: 0.12 + Math.random() * 0.13,
          liftStrength: 0.04 + Math.random() * 0.1,
          spinDrag: 0.02 + Math.random() * 0.03,
          spinWobble: 0.002 + Math.random() * 0.006,
        })
      }
      startAnimation()
    }

    const drawNote = (note: FloatingNote, opacity: number) => {
      const ripple = Math.sin(note.age * 0.14 + note.phase)
      const segments = 18
      const sourceStripWidth = dollarImage.naturalWidth / segments
      const destinationStripWidth = note.width / segments
      context.save()
      context.translate(note.x, note.y)
      context.rotate(note.angle)
      context.scale(0.96 + Math.abs(ripple) * 0.04, 0.98 + Math.sin(note.age * 0.11 + note.phase) * 0.02)
      context.globalAlpha = opacity
      for (let index = 0; index < segments; index += 1) {
        const progress = (index + 0.5) / segments
        const bend = Math.sin(progress * Math.PI) * ripple * note.height * 0.12
        const flutter = Math.sin(progress * Math.PI * 2 + note.age * 0.19 + note.phase) * note.height * 0.025
        context.drawImage(
          dollarImage,
          index * sourceStripWidth,
          0,
          sourceStripWidth + 1,
          dollarImage.naturalHeight,
          -note.width / 2 + index * destinationStripWidth,
          -note.height / 2 + bend + flutter,
          destinationStripWidth + 0.5,
          note.height,
        )
      }
      context.restore()
    }

    const startAnimation = () => {
      if (!frame && notes.length && dollarImage.complete && dollarImage.naturalWidth) {
        frame = requestAnimationFrame(animate)
      }
    }

    const onImageError = () => console.error('Unable to load the dollar image for the landing-page animation.')

    function animate(timestamp: number) {
      frame = 0
      if (!context || !dollarImage.complete || !dollarImage.naturalWidth) return
      const delta = lastFrameTime ? Math.min(2.5, Math.max(0.5, (timestamp - lastFrameTime) / 16.67)) : 1
      lastFrameTime = timestamp
      const windFade = Math.max(0, 1 - (timestamp - windAt) / 850)
      const airX = windX * windFade
      const airY = windY * windFade
      context.clearRect(0, 0, width, height)
      for (let index = notes.length - 1; index >= 0; index -= 1) {
        const note = notes[index]
        note.age += delta
        const relativeX = airX - note.vx
        const relativeY = airY - note.vy
        const airflow = Math.min(1, Math.hypot(relativeX, relativeY) / 8)
        const lift = Math.sin(note.age * note.flutterSpeed + note.phase) * airflow * note.liftStrength
        const turbulence = Math.sin(note.age * 0.035 + note.phase) * 0.35
        const sway = Math.sin(note.age * note.swaySpeed + note.phase) * note.swayStrength

        note.vx += (relativeX * 0.025 + turbulence * 0.04 + sway) * delta
        note.vy += (note.gravity + relativeY * 0.035 - lift) * delta
        note.vx *= Math.pow(note.horizontalDrag, delta)
        note.vy = Math.min(note.maxFallSpeed, note.vy * Math.pow(note.verticalDrag, delta))
        note.x += note.vx * delta
        note.y += note.vy * delta
        note.angularVelocity += (airX * 0.001 + Math.sin(note.age * 0.1 + note.phase) * note.spinWobble - note.angularVelocity * note.spinDrag) * delta
        note.angle += note.angularVelocity * delta
        const fadeIn = Math.min(1, note.age / 8)
        const fadeOut = Math.min(1, (note.lifetime - note.age) / 24)
        drawNote(note, Math.max(0, Math.min(fadeIn, fadeOut)) * 0.92)
        if (note.age >= note.lifetime || note.x < -note.width || note.x > width + note.width || note.y < -note.height || note.y > height + note.height) notes.splice(index, 1)
      }
      if (notes.length) frame = requestAnimationFrame(animate)
    }

    dollarImage.addEventListener('load', startAnimation)
    dollarImage.addEventListener('error', onImageError)
    dollarImage.src = '/dollar.jpg'

    const onPointerMove = (event: PointerEvent) => {
      const now = performance.now()
      const prior = previousPointer
      previousPointer = { x: event.clientX, y: event.clientY, time: now }
      if (!prior || now - lastSpawn < 55) return
      const dx = event.clientX - prior.x
      const dy = event.clientY - prior.y
      if (Math.hypot(dx, dy) < 10) return
      lastSpawn = now
      const elapsed = Math.max(16, now - prior.time)
      windX = Math.max(-8, Math.min(8, dx / elapsed * 16))
      windY = Math.max(-8, Math.min(8, dy / elapsed * 16))
      windAt = now
      addNotes(event.clientX, event.clientY, Math.min(2, Math.ceil(Math.hypot(dx, dy) / 45)))
    }

    const onPointerDown = (event: PointerEvent) => {
      addNotes(event.clientX, event.clientY, event.pointerType === 'touch' ? 1 : 3)
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })

    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      dollarImage.removeEventListener('load', startAnimation)
      dollarImage.removeEventListener('error', onImageError)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[15]"/>
}
