type FireworkBurst = {
  left: string
  top: string
  color: 'coral' | 'gold' | 'mint'
  delay: number
}

const bursts: FireworkBurst[] = [
  { left: '24%', top: '39%', color: 'coral', delay: 0 },
  { left: '73%', top: '32%', color: 'gold', delay: 0.45 },
  { left: '53%', top: '67%', color: 'mint', delay: 0.9 },
]

const angles = Array.from({ length: 18 }, (_, index) => index * 20)

export function FireworksBackground({ className = '' }: { className?: string }) {
  return (
    <div className={`fireworks-background ${className}`} aria-hidden="true">
      {bursts.map((burst) => (
        <div
          key={burst.color}
          className={`firework-burst firework-burst-${burst.color}`}
          style={{ left: burst.left, top: burst.top }}
        >
          {angles.map((angle) => (
            <span className="firework-ray" key={angle} style={{ transform: `rotate(${angle}deg)` }}>
              <i style={{ animationDelay: `${burst.delay + (angle % 5) * 0.035}s` }} />
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}
