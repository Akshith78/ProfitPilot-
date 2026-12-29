type HexagonBackgroundProps = {
  className?: string
}

const hexagons = Array.from({ length: 19 * 14 }, (_, index) => {
  const row = Math.floor(index / 19) - 1
  const column = (index % 19) - 1
  const side = 44
  const horizontalSpacing = Math.sqrt(3) * side
  const centerX = column * horizontalSpacing + (row % 2 === 0 ? 0 : horizontalSpacing / 2)
  const centerY = row * side * 1.5
  const points = Array.from({ length: 6 }, (_, pointIndex) => {
    const angle = ((pointIndex * 60 - 90) * Math.PI) / 180
    return `${(centerX + side * Math.cos(angle)).toFixed(1)},${(centerY + side * Math.sin(angle)).toFixed(1)}`
  }).join(' ')

  return {
    points,
    accent: (row * 11 + column * 7) % 23 === 0,
    delay: `${(Math.abs(row + column) % 7) * 0.35}s`,
  }
})

export function HexagonBackground({ className = '' }: HexagonBackgroundProps) {
  return (
    <div className={`hexagon-background ${className}`} aria-hidden="true">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
        {hexagons.map((hexagon, index) => (
          <polygon
            key={index}
            points={hexagon.points}
            className={hexagon.accent ? 'hexagon-cell hexagon-cell-accent' : 'hexagon-cell'}
            style={{ animationDelay: hexagon.delay }}
          />
        ))}
      </svg>
    </div>
  )
}
