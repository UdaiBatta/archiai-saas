import { useRef, type PointerEvent, type RefObject } from 'react'
import { Home, RotateCcw, RotateCw } from 'lucide-react'
import { cardinalName, edgeCardinals, type OrientationMeta, type ScreenEdge } from './orientationModel'
import type { CubeFace } from './viewDirection'

const SIZE = 60
const half = SIZE / 2
const FACES: { face: CubeFace; transform: string }[] = [
  { face: 'bottom', transform: `translateZ(${half}px)` },
  { face: 'right', transform: `rotateY(90deg) translateZ(${half}px)` },
  { face: 'top', transform: `rotateY(180deg) translateZ(${half}px)` },
  { face: 'left', transform: `rotateY(-90deg) translateZ(${half}px)` },
  { face: 'above', transform: `rotateX(90deg) translateZ(${half}px)` },
  { face: 'below', transform: `rotateX(-90deg) translateZ(${half}px)` },
]
const PLAIN: Record<ScreenEdge, string> = { bottom: 'Front', right: 'Right', top: 'Back', left: 'Left' }

/** What a side is called: its compass name once the plan knows its north. */
export const sideName = (edge: ScreenEdge, orientation: OrientationMeta | null) =>
  orientation ? cardinalName(edgeCardinals(orientation)[edge])! : PLAIN[edge]

const round = 'grid h-7 w-7 place-items-center rounded-full border border-ink/10 bg-graphite-800/95 text-muted shadow transition-colors hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent'

interface ViewCubeProps {
  /** Turned every frame by ViewLink. */
  cubeRef: RefObject<HTMLDivElement>
  orientation: OrientationMeta | null
  onFace: (face: CubeFace) => void
  /** Quarter turns: +1 turns the building to the right. */
  onTurn: (step: 1 | -1) => void
  onOrbit: (theta: number, phi: number) => void
  onHome: () => void
}

/**
 * The building's orientation as a small cube: click a side to face it, drag it
 * to turn freely, or step round by quarter turns. Plain HTML, so it works from
 * the keyboard and costs the graphics card nothing.
 */
export function ViewCube({ cubeRef, orientation, onFace, onTurn, onOrbit, onHome }: ViewCubeProps) {
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current
    if (!from) return
    const dx = event.clientX - from.x
    const dy = event.clientY - from.y
    if (!from.moved && Math.hypot(dx, dy) < 4) return
    // Captured only once it is a drag, or a click would never reach its face.
    if (!from.moved) event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, moved: true }
    onOrbit(-dx * 0.014, -dy * 0.014)
  }
  return (
    <div role="group" aria-label="View direction" className="absolute right-4 top-28 z-20 flex select-none flex-col items-center gap-3">
      <div
        className="grid h-[92px] w-[92px] cursor-grab touch-none place-items-center active:cursor-grabbing"
        style={{ perspective: 420 }}
        onPointerDown={(event) => { if (event.button === 0) drag.current = { x: event.clientX, y: event.clientY, moved: false } }}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
      >
        <div ref={cubeRef} className="relative" style={{ width: SIZE, height: SIZE, transformStyle: 'preserve-3d' }}>
          {FACES.map(({ face, transform }) => {
            const level = face !== 'above' && face !== 'below'
            const name = level ? sideName(face, orientation) : face === 'above' ? 'Top' : 'Below'
            return (
              <button
                key={face}
                type="button"
                aria-label={level ? `View from the ${name.toLowerCase()}` : face === 'above' ? 'View from above' : 'View from below'}
                onClick={() => onFace(face)}
                style={{ transform, backfaceVisibility: 'hidden' }}
                className="absolute inset-0 grid place-items-center rounded-[3px] border border-ink/25 bg-graphite-700/95 text-[11px] font-semibold text-ink transition-colors hover:bg-accent hover:text-graphite-950 focus-visible:bg-accent focus-visible:text-graphite-950 focus-visible:outline-none"
              >
                {name}
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex gap-1.5">
        <button type="button" aria-label="Turn left a quarter" title="Turn left a quarter" onClick={() => onTurn(-1)} className={round}><RotateCcw className="h-3.5 w-3.5" /></button>
        <button type="button" aria-label="Reset the view" title="Reset the view" onClick={onHome} className={round}><Home className="h-3.5 w-3.5" /></button>
        <button type="button" aria-label="Turn right a quarter" title="Turn right a quarter" onClick={() => onTurn(1)} className={round}><RotateCw className="h-3.5 w-3.5" /></button>
      </div>
    </div>
  )
}
