/**
 * Where a dragged object goes: axis locks, typed distances and lining up with
 * the rest of the plan. Pure plan maths shared by the 3D view and the light
 * plan, so both move things the same way.
 */
import { quarterTurnPlanSize } from '../utils/quarterTurn'

export type PlanAxis = 'x' | 'z'
export interface PlanPoint { x: number; z: number }

export interface AssistBox {
  id: string
  position: { x: number; z: number }
  size: { w: number; d: number }
  rotation: { y: number }
}

export interface MoveInput {
  /** Where the pointer alone would put it. */
  to: PlanPoint
  /** Axis chosen with X/Z or an axis arrow; Shift locks to the stronger one. */
  lock: PlanAxis | null
  shift: boolean
  /** Distance typed during the drag ('' = follow the pointer). */
  typed: string
}

export interface MoveResult {
  position: PlanPoint
  /** The one axis it moves along, or null when free. */
  axis: PlanAxis | null
  /** Axes that may still snap to touching neighbours: none for an exact distance. */
  snapAxes: PlanAxis[]
}

const other = (axis: PlanAxis): PlanAxis => (axis === 'x' ? 'z' : 'x')
/** Low edge, centre and high edge along each axis. */
const marks = (box: Omit<AssistBox, 'id'>, axis: PlanAxis): [number, number, number] => {
  const { w, d } = quarterTurnPlanSize(box.size, box.rotation.y)
  const half = (axis === 'x' ? w : d) / 2
  return [box.position[axis] - half, box.position[axis], box.position[axis] + half]
}

/** Smallest shift within `tolerance` that lines edges up with edges, or centre with centre. */
function alignShift(box: Omit<AssistBox, 'id'>, others: AssistBox[], axis: PlanAxis, tolerance: number): number {
  const [low, centre, high] = marks(box, axis)
  let best = Infinity
  for (const o of others) {
    const [oLow, oCentre, oHigh] = marks(o, axis)
    for (const shift of [oLow - low, oHigh - low, oLow - high, oHigh - high, oCentre - centre]) {
      if (Math.abs(shift) < Math.abs(best)) best = shift
    }
  }
  return Math.abs(best) <= tolerance ? best : 0
}

/** A number while it is being typed: "-", "." and "" are not one yet. */
export function typedDistance(typed: string): number | null {
  const value = Number(typed)
  return typed.trim() === '' || !Number.isFinite(value) ? null : value
}

export function resolveMove(start: Omit<AssistBox, 'id'>, input: MoveInput, others: AssistBox[], tolerance: number): MoveResult {
  const dx = input.to.x - start.position.x
  const dz = input.to.z - start.position.z
  const strong: PlanAxis = Math.abs(dx) >= Math.abs(dz) ? 'x' : 'z'
  const distance = typedDistance(input.typed)
  const axis = input.lock ?? (input.shift || distance !== null ? strong : null)
  const position = { x: input.to.x, z: input.to.z }
  if (axis) position[other(axis)] = start.position[other(axis)]
  if (axis && distance !== null) {
    // The way the pointer went; a minus sign goes back the other way.
    const way = (axis === 'x' ? dx : dz) < 0 ? -1 : 1
    position[axis] = start.position[axis] + way * distance
    return { position, axis, snapAxes: [] }
  }
  const free: PlanAxis[] = axis ? [axis] : ['x', 'z']
  for (const a of free) position[a] += alignShift({ ...start, position }, others, a, tolerance)
  return { position, axis, snapAxes: free }
}

/** A line two objects share: `axis` 'x' runs along x = at, from/to are the other axis. */
export interface Guide { axis: PlanAxis; at: number; from: number; to: number; centre: boolean }

const SAME = 0.002

/** The lines `box` currently shares with other objects, one per position, reaching over all of them. */
export function guidesFor(box: Omit<AssistBox, 'id'>, others: AssistBox[]): Guide[] {
  const guides: Guide[] = []
  for (const axis of ['x', 'z'] as const) {
    const own = marks(box, axis)
    const [ownFrom, , ownTo] = marks(box, other(axis))
    own.forEach((at, i) => {
      let from = ownFrom, to = ownTo, found = false
      for (const o of others) {
        const [low, centre, high] = marks(o, axis)
        if (!(i === 1 ? [centre] : [low, high]).some((v) => Math.abs(v - at) < SAME)) continue
        const [oFrom, , oTo] = marks(o, other(axis))
        from = Math.min(from, oFrom)
        to = Math.max(to, oTo)
        found = true
      }
      if (found) guides.push({ axis, at, from, to, centre: i === 1 })
    })
  }
  return guides
}
