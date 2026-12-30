/** The drawn parts of the sign-in page. Plain SVG moved by CSS, so it costs nothing on a slow computer. */

const EASE = 'transition-all duration-700 ease-[cubic-bezier(0.22,0.9,0.3,1)]'

// A small house plan, drawn further at each step: outside walls, rooms, doors.
const MARK = [
  'M4 4H44V40H28M20 40H4V4',
  'M4 24H16M24 24H44M28 4V14M28 21V24',
  'M20 40A8 8 0 0 1 28 32V40M16 24A8 8 0 0 1 24 16V24',
]

export function PlanMark({ step }: { step: number }) {
  return (
    <svg viewBox="0 0 48 44" className="h-16 w-16" fill="none" strokeLinecap="square" aria-hidden="true">
      {MARK.map((d, i) => (
        <path
          key={d}
          d={d}
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={i <= step ? 0 : 1}
          strokeWidth={i === 2 ? 1.5 : 3}
          className={`${i === 2 ? 'stroke-accent-bright' : i ? 'stroke-ink/70' : 'stroke-accent'} ${i ? EASE : 'motion-safe:animate-draw'} ${i <= step ? 'opacity-100' : 'opacity-0'}`}
        />
      ))}
    </svg>
  )
}

const PIXEL = 8
const COLUMNS = 340

/** A row of buildings with windows, the same on every visit. Windows come in one group per step. */
function skyline(seed: number, low: number, high: number) {
  let n = seed
  const next = () => (n = (n * 16807) % 2147483647) / 2147483647
  let walls = `M0 ${high}`
  const windows = ['', '', '']
  for (let x = 0; x < COLUMNS; ) {
    const width = 3 + 2 * Math.floor(next() * 4)
    const top = high - Math.floor(low + next() * (high - low))
    walls += `V${top}H${x + width}`
    for (let wx = x + 1; wx < x + width - 1; wx += 2) {
      for (let wy = top + 1; wy < high - 1; wy += 2) {
        const pick = Math.floor(next() * 12)
        if (pick < 3) windows[pick] += `M${wx} ${wy}h1v1h-1z`
      }
    }
    x += width
  }
  return { walls: `${walls}V${high}Z`, windows, height: high }
}

// Far to near.
const LAYERS = [
  { ...skyline(11, 9, 23), wall: 'fill-ember-deep/25', light: 'fill-ember-deep', shift: 2 },
  { ...skyline(29, 5, 16), wall: 'fill-ember-deep/60', light: 'fill-accent-dim', shift: 5 },
  { ...skyline(53, 2, 9), wall: 'fill-graphite-950', light: 'fill-accent-bright', shift: 10 },
]

/** A city at night along the bottom edge: it slides past, and more windows light up, with each step. */
export function PixelSkyline({ step }: { step: number }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-52 overflow-hidden">
      {LAYERS.map((layer, i) => (
        <div key={layer.shift} className="absolute bottom-0 left-0 motion-safe:animate-rise" style={{ animationDelay: `${i * 120}ms` }}>
          <svg
            width={COLUMNS * PIXEL}
            height={layer.height * PIXEL}
            viewBox={`0 0 ${COLUMNS} ${layer.height}`}
            shapeRendering="crispEdges"
            className={`max-w-none ${EASE}`}
            style={{ transform: `translateX(${-step * layer.shift * PIXEL}px)` }}
          >
            <path d={layer.walls} className={layer.wall} />
            {layer.windows.map((d, group) => (
              <path key={group} d={d} className={`${layer.light} transition-opacity duration-1000 ${group <= step ? 'opacity-90' : 'opacity-0'}`} />
            ))}
          </svg>
        </div>
      ))}
    </div>
  )
}
