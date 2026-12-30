// Used by the light plan: nothing here may import the 3D engine.
import { useCanvasStore } from '../../store/canvasStore'
import { capabilitiesOf } from '../../store/componentRegistry'
import { guidesFor, type PlanAxis, type PlanPoint } from '../../store/moveAssist'
import { EDITOR_PALETTE } from './editorPalette'
import { useMoveInfo } from './moveSession'

interface PlanLine { key: string; a: PlanPoint; b: PlanPoint; color: string; dashed: boolean }
const AXIS_COLOR: Record<PlanAxis, string> = { x: EDITOR_PALETTE.axisX, z: EDITOR_PALETTE.axisZ }
/** How far the line of a locked axis runs past where the object started, metres. */
const REACH = 60

/** What to draw while something moves: its locked axis, and the lines it now shares with others. */
export function useMoveLines(): PlanLine[] {
  const move = useMoveInfo((s) => s.move)
  const rooms = useCanvasStore((s) => (move ? s.rooms : null))
  const room = move && rooms?.find((o) => o.id === move.before.id)
  if (!move || !rooms || !room) return []
  const lines: PlanLine[] = []
  const { axis } = move.result
  const { x, z } = move.before.position
  if (axis) {
    const [a, b] = axis === 'x' ? [{ x: x - REACH, z }, { x: x + REACH, z }] : [{ x, z: z - REACH }, { x, z: z + REACH }]
    lines.push({ key: 'axis', a, b, color: AXIS_COLOR[axis], dashed: false })
  }
  if (typeof room.hostWallId === 'string') return lines
  const others = rooms.filter((o) => o.id !== room.id && (o.floorLevel ?? 0) === (room.floorLevel ?? 0) && capabilitiesOf(o).category === 'space')
  for (const guide of guidesFor(room, others)) {
    const [a, b] = guide.axis === 'x'
      ? [{ x: guide.at, z: guide.from }, { x: guide.at, z: guide.to }]
      : [{ x: guide.from, z: guide.at }, { x: guide.to, z: guide.at }]
    lines.push({ key: `${guide.axis}${guide.at.toFixed(3)}`, a, b, color: EDITOR_PALETTE.guide, dashed: guide.centre })
  }
  return lines
}

/** The lines in the light plan (MoveGuides draws them in 3D). */
export function LightMoveGuides() {
  return (
    <g pointerEvents="none">
      {useMoveLines().map(({ key, a, b, color, dashed }) => (
        <line key={key} data-testid={`move-line-${key}`} x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke={color} strokeWidth={1.6} strokeDasharray={dashed ? '6 4' : undefined} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  )
}

const signed = (value: number) => `${value < -0.0005 ? '−' : ''}${Math.abs(value).toFixed(2)} m`

/** How far it has moved, live, and how to be exact. */
export function MoveReadout() {
  const move = useMoveInfo((s) => s.move)
  const room = useCanvasStore((s) => (move ? s.rooms.find((o) => o.id === move.before.id) : undefined))
  const floorName = useCanvasStore((s) => s.floors.find((f) => f.level === move?.level)?.name)
  if (!move || !room) return null
  const { axis } = move.result
  return (
    <div role="status" className="pointer-events-none absolute bottom-32 left-1/2 z-30 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col items-center gap-1 rounded-xl border border-ink/15 bg-graphite-800/95 px-4 py-2 shadow-lg">
      <div className="flex items-center gap-4 font-mono text-sm tabular-nums text-ink">
        {(['x', 'z'] as const).map((a) => (
          <span key={a} className={axis && axis !== a ? 'opacity-35' : ''}>
            <span className="mr-1.5 font-semibold" style={{ color: AXIS_COLOR[a] }}>{a.toUpperCase()}</span>
            {axis === a && move.typed ? <span className="rounded bg-accent px-1.5 text-graphite-950">{move.typed} m</span> : signed(room.position[a] - move.before.position[a])}
          </span>
        ))}
        {floorName && <span className="font-sans text-xs font-semibold" style={{ color: EDITOR_PALETTE.axisY }}>to {floorName}</span>}
      </div>
      <p className="text-[11px] text-muted">{move.lift ? 'Drag up or down to another floor · Esc cancels' : 'Type a distance · Shift, X or Z keeps to one axis · Esc cancels'}</p>
    </div>
  )
}
