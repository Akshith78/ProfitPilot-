import { useEffect, useRef } from 'react'

type Particle = {
  localX: number
  localY: number
  depth: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  phase: number
  color: string
}

type PolygonPoint = [number, number]

const HEAD_OUTLINE: PolygonPoint[] = [
  [380, 193], [428, 204], [471, 231], [499, 270], [508, 315],
  [500, 356], [487, 400], [470, 444], [441, 486], [407, 511],
  [367, 510], [331, 495], [301, 466], [279, 428], [262, 388],
  [254, 349], [258, 308], [271, 270], [294, 237], [330, 211],
  [356, 198],
]

const BODY_OUTLINE: PolygonPoint[] = [
  [303, 486], [344, 509], [414, 510], [463, 514], [500, 536],
  [536, 568], [564, 614], [585, 669], [599, 730], [596, 792],
  [585, 858], [596, 929], [609, 1023], [164, 1023], [179, 936],
  [157, 880], [132, 822], [111, 765], [106, 711], [118, 660],
  [143, 615], [174, 580], [213, 551], [252, 520], [284, 497],
]

function isInsidePolygon(x: number, y: number, points: PolygonPoint[]) {
  let inside = false
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const [currentX, currentY] = points[index]
    const [previousX, previousY] = points[previous]
    const crosses = (currentY > y) !== (previousY > y)
      && x < (previousX - currentX) * (y - currentY) / (previousY - currentY) + currentX
    if (crosses) inside = !inside
  }
  return inside
}

export default function FounderFaceParticles() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    const source = new Image()
    const particles: Particle[] = []
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = motionPreference.matches
    let width = 0
    let height = 0
    let scale = 1
    let yaw = 0.08
    let pitch = 0
    let frame = 0
    let lastFrameTime = 0
    let pointerX = -1000
    let pointerY = -1000
    let pointerNearFace = false
    let pointerEnergy = 0
    let rippleAge = 40
    let dragging = false
    let dragPointerId = -1
    let dragPosition: { x: number; y: number } | undefined
    let previousPointer: { x: number; y: number } | undefined

    const project = (particle: Particle) => {
      const cosYaw = Math.cos(yaw)
      const sinYaw = Math.sin(yaw)
      const cosPitch = Math.cos(pitch)
      const sinPitch = Math.sin(pitch)
      const localX = particle.localX * scale
      const localY = particle.localY * scale
      const rotatedX = localX * cosYaw - particle.depth * sinYaw
      const rotatedZ = localX * sinYaw + particle.depth * cosYaw
      const rotatedY = localY * cosPitch - rotatedZ * sinPitch
      const depth = localY * sinPitch + rotatedZ * cosPitch
      const perspective = 620 / (620 - depth)
      return {
        x: width / 2 + rotatedX * perspective,
        y: height / 2 + rotatedY * perspective,
        perspective,
      }
    }

    const resize = () => {
      const bounds = canvas.getBoundingClientRect()
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = bounds.width
      height = bounds.height
      if (!width || !height || !source.naturalWidth || !source.naturalHeight) return

      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      scale = Math.min(width / source.naturalWidth, height / source.naturalHeight) * 0.9

      for (const particle of particles) {
        const projected = project(particle)
        particle.x = projected.x
        particle.y = projected.y
        particle.vx = 0
        particle.vy = 0
      }
      startAnimation()
    }

    const buildParticles = () => {
      const sourceWidth = source.naturalWidth
      const sourceHeight = source.naturalHeight
      const sampleCanvas = document.createElement('canvas')
      sampleCanvas.width = sourceWidth
      sampleCanvas.height = sourceHeight
      const sampleContext = sampleCanvas.getContext('2d')
      if (!sampleContext) {
        console.error('Unable to prepare the founder photo for 3D particle rendering.')
        return
      }

      sampleContext.drawImage(source, 0, 0)
      const pixels = sampleContext.getImageData(0, 0, sourceWidth, sourceHeight).data
      particles.length = 0
      const step = 9

      for (let y = 0; y < sourceHeight; y += step) {
        for (let x = 0; x < sourceWidth; x += step) {
          const inHead = isInsidePolygon(x, y, HEAD_OUTLINE)
          if (!inHead && !isInsidePolygon(x, y, BODY_OUTLINE)) continue

          const pixel = (y * sourceWidth + x) * 4
          const red = pixels[pixel]
          const green = pixels[pixel + 1]
          const blue = pixels[pixel + 2]
          const skin = red > green * 1.12 && red > blue * 1.08
          let depth = 4 + (red + green + blue) / 765 * 12

          if (inHead) {
            const faceX = (x - 384) / 132
            const faceY = (y - 355) / 174
            depth += Math.max(0, 1 - faceX * faceX - faceY * faceY) * 58
          } else {
            depth += Math.max(0, (red + green + blue - 240) / 765) * 18
          }
          if (skin) depth += 14
          depth += (Math.random() - 0.5) * 5

          const color = skin
            ? '255, 202, 174'
            : `${Math.min(255, Math.round(red * 0.7 + 88))}, ${Math.min(255, Math.round(green * 0.7 + 95))}, ${Math.min(255, Math.round(blue * 0.72 + 96))}`

          particles.push({
            localX: x - sourceWidth / 2,
            localY: y - sourceHeight / 2,
            depth,
            x: width / 2,
            y: height / 2,
            vx: 0,
            vy: 0,
            radius: 0.65 + Math.random() * 0.75,
            phase: Math.random() * Math.PI * 2,
            color,
          })
        }
      }
    }

    const isNearFace = (x: number, y: number) => {
      const normalizedX = (x - width * 0.5) / (width * 0.22)
      const normalizedY = (y - height * 0.35) / (height * 0.22)
      return normalizedX * normalizedX + normalizedY * normalizedY <= 1.2
    }

    const startAnimation = () => {
      if (!frame && particles.length) frame = requestAnimationFrame(animate)
    }

    const updatePointer = (x: number, y: number) => {
      const wasNearFace = pointerNearFace
      pointerX = x
      pointerY = y
      pointerNearFace = isNearFace(x, y)

      if (pointerNearFace) {
        if (!wasNearFace) rippleAge = 0
        if (previousPointer) {
          pointerEnergy = Math.min(1, pointerEnergy + Math.hypot(x - previousPointer.x, y - previousPointer.y) * 0.022)
        } else {
          pointerEnergy = Math.max(pointerEnergy, 0.78)
        }
        previousPointer = { x, y }
      } else {
        previousPointer = undefined
      }
      startAnimation()
    }

    const onPointerMove = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top

      if (dragging && event.pointerId === dragPointerId && dragPosition) {
        yaw += (x - dragPosition.x) * 0.009
        pitch = Math.max(-0.9, Math.min(0.9, pitch + (y - dragPosition.y) * 0.007))
        dragPosition = { x, y }
        pointerEnergy = 1
      }
      updatePointer(x, y)
    }

    const onPointerDown = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top
      dragging = true
      dragPointerId = event.pointerId
      dragPosition = { x, y }
      pointerEnergy = 1
      rippleAge = 0
      canvas.setPointerCapture(event.pointerId)
      updatePointer(x, y)
    }

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== dragPointerId) return
      dragging = false
      dragPointerId = -1
      dragPosition = undefined
      if (event.pointerType === 'touch') {
        pointerNearFace = false
        previousPointer = undefined
      }
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      startAnimation()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const rotationStep = 0.12
      if (event.key === 'ArrowLeft') yaw -= rotationStep
      else if (event.key === 'ArrowRight') yaw += rotationStep
      else if (event.key === 'ArrowUp') pitch = Math.max(-0.9, pitch - rotationStep)
      else if (event.key === 'ArrowDown') pitch = Math.min(0.9, pitch + rotationStep)
      else return
      event.preventDefault()
      pointerEnergy = 0.65
      startAnimation()
    }

    const onMotionPreferenceChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches
      startAnimation()
    }

    const onImageLoad = () => {
      buildParticles()
      resize()
    }
    const onImageError = () => console.error('Unable to load the founder photo for particle rendering.')

    source.addEventListener('load', onImageLoad)
    source.addEventListener('error', onImageError)
    source.src = '/founder-photo.jpeg'
    motionPreference.addEventListener('change', onMotionPreferenceChange)
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
    canvas.addEventListener('keydown', onKeyDown)

    return () => {
      source.removeEventListener('load', onImageLoad)
      source.removeEventListener('error', onImageError)
      motionPreference.removeEventListener('change', onMotionPreferenceChange)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('keydown', onKeyDown)
      if (frame) cancelAnimationFrame(frame)
    }

    function animate(timestamp: number) {
      frame = 0
      if (!canvas || !context) return
      const delta = lastFrameTime ? Math.min(2.5, Math.max(0.5, (timestamp - lastFrameTime) / 16.67)) : 1
      lastFrameTime = timestamp
      pointerEnergy *= Math.pow(0.92, delta)

      if (!dragging && !reducedMotion) {
        const idleYaw = Math.sin(timestamp * 0.00035) * 0.28
        yaw += (idleYaw - yaw) * 0.003
        pitch += (0.025 - pitch) * 0.003
      }

      canvas.parentElement?.style.setProperty('--face-pointer-x', `${pointerX}px`)
      canvas.parentElement?.style.setProperty('--face-pointer-y', `${pointerY}px`)
      canvas.parentElement?.style.setProperty('--face-particle-energy', `${pointerNearFace ? Math.max(0.42, pointerEnergy) : pointerEnergy}`)
      context.clearRect(0, 0, width, height)
      context.globalCompositeOperation = 'screen'
      let settling = false

      for (const particle of particles) {
        const target = project(particle)
        const distanceToTargetX = target.x - particle.x
        const distanceToTargetY = target.y - particle.y
        const distanceToPointer = Math.hypot(particle.x - pointerX, particle.y - pointerY)
        const influence = pointerNearFace ? Math.max(0, 1 - distanceToPointer / 126) : 0

        particle.vx += distanceToTargetX * 0.045 * delta
        particle.vy += distanceToTargetY * 0.045 * delta
        if (influence > 0) {
          const safeDistance = Math.max(1, distanceToPointer)
          const force = influence * (0.3 + pointerEnergy * 3.2) * delta
          particle.vx += ((particle.x - pointerX) / safeDistance * force) - ((particle.y - pointerY) / safeDistance * force * 0.34)
          particle.vy += ((particle.y - pointerY) / safeDistance * force) + ((particle.x - pointerX) / safeDistance * force * 0.34)
        }

        particle.vx *= Math.pow(0.83, delta)
        particle.vy *= Math.pow(0.83, delta)
        particle.x += particle.vx * delta
        particle.y += particle.vy * delta
        if (Math.abs(distanceToTargetX) > 0.5 || Math.abs(distanceToTargetY) > 0.5
          || Math.abs(particle.vx) > 0.05 || Math.abs(particle.vy) > 0.05) settling = true

        const glow = Math.max(0, 1 - distanceToPointer / 126)
        const shimmer = 0.78 + Math.sin(timestamp * 0.0026 + particle.phase) * 0.18
        context.globalAlpha = (0.72 + glow * 0.28) * shimmer
        context.fillStyle = `rgb(${particle.color})`
        context.beginPath()
        context.arc(particle.x, particle.y, (particle.radius + glow * 0.7) * target.perspective, 0, Math.PI * 2)
        context.fill()
      }

      if (rippleAge < 34) {
        context.globalAlpha = (1 - rippleAge / 34) * 0.8
        context.strokeStyle = 'rgb(151, 244, 224)'
        context.lineWidth = 1.8
        context.beginPath()
        context.arc(pointerX, pointerY, 18 + rippleAge * 3, 0, Math.PI * 2)
        context.stroke()
        rippleAge += delta
      }

      context.globalAlpha = 1
      context.globalCompositeOperation = 'source-over'
      if (!reducedMotion || dragging || pointerNearFace || pointerEnergy > 0.02 || settling) {
        frame = requestAnimationFrame(animate)
      }
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="founder-face-particles"
      aria-label="Rotatable particle portrait. Drag or use arrow keys to rotate; move over the face to scatter particles."
      tabIndex={0}
    />
  )
}
