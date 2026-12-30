import { create } from 'zustand'
import { useCanvasStore, type Room } from '../../store/canvasStore'
import { capabilitiesOf } from '../../store/componentRegistry'
import { resolveMove, type MoveResult, type PlanAxis, type PlanPoint } from '../../store/moveAssist'
import { cloneRoom, movedTo } from './topViewModel'

/** A dragged edge this close on screen to another room's lines up with it. */
export const ALIGN_PX = 8

/** What the drawing shows while something is being moved. */
export interface MoveInfo {
  before: Room
  result: MoveResult
  typed: string
  /** The storey it would land on, when that is another one. */
  level: number | null
  /** Only up or down (the green arrow): nothing to type or lock. */
  lift: boolean
}
export const useMoveInfo = create<{ move: MoveInfo | null }>(() => ({ move: null }))

export interface Move {
  /** Follow the pointer to a plan point. */
  to: (point: PlanPoint, shift: boolean) => void
  /** Aim for another storey; it changes floor on release. */
  toLevel: (level: number) => void
  end: (cancelled: boolean) => void
}

/** Objects worth lining up with: the rooms (and loose objects) on the same storey. */
const alignable = (room: Room) =>
  useCanvasStore.getState().rooms.filter((o) =>
    o.id !== room.id && (o.floorLevel ?? 0) === (room.floorLevel ?? 0) && typeof o.hostWallId !== 'string' && capabilitiesOf(o).category !== 'structure')

const TYPED = /^[\d.-]$/

/**
 * One move of one object, for every view: previews without history, locks to
 * an axis (Shift, X, Z or an axis arrow), takes a typed distance, lines up
 * with the other rooms, and ends as a single undo step or a full restore.
 */
export function startMove(room: Room, { lock = null, lift = false, tolerance }: { lock?: PlanAxis | null; lift?: boolean; tolerance: number }): Move {
  const before = cloneRoom(room)
  const historySnapshot = useCanvasStore.getState().createHistorySnapshot()
  // Doors and windows follow their wall instead.
  const others = typeof room.hostWallId === 'string' ? [] : alignable(room)
  const input = { to: { x: before.position.x, z: before.position.z } as PlanPoint, lock, shift: false, typed: '' }
  let level: number | null = null
  let result: MoveResult = { position: input.to, axis: lock, snapAxes: [] }

  const apply = () => {
    result = resolveMove(before, input, others, tolerance)
    useCanvasStore.getState().updateRoom(before.id, movedTo(before, { ...before.position, ...result.position }), { log: false, snapAxes: result.snapAxes })
    useMoveInfo.setState({ move: { before, result, typed: input.typed, level, lift } })
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Shift' && !lift) {
      input.shift = event.type === 'keydown'
      apply()
      return
    }
    if (event.type !== 'keydown' || event.ctrlKey || event.metaKey || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === 'escape') {
      // Puts it back and keeps it selected; Escape again deselects.
      event.preventDefault()
      event.stopImmediatePropagation()
      window.dispatchEvent(new Event('archiai:cancel-canvas-interaction'))
      return
    }
    if (lift && key !== 'backspace') return
    if (key === 'x' || key === 'z') input.lock = input.lock === key ? null : key
    else if (key === 'backspace') input.typed = input.typed.slice(0, -1)
    else if (TYPED.test(key)) input.typed += key
    else if (key !== 'enter') return
    // Backspace would delete the object, and Enter press a focused button.
    event.preventDefault()
    event.stopImmediatePropagation()
    apply()
  }
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKey, true)

  return {
    to: (point, shift) => {
      input.to = point
      input.shift = shift
      apply()
    },
    toLevel: (next) => {
      level = next === (before.floorLevel ?? 0) ? null : next
      apply()
    },
    end: (cancelled) => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      useMoveInfo.setState({ move: null })
      const { rooms, floors, selectedFloor, updateRoom, setSelectedFloor } = useCanvasStore.getState()
      const current = rooms.find((o) => o.id === before.id)
      if (!current) return
      const floor = level === null ? undefined : floors.find((f) => f.level === level)
      const moved = Math.abs(current.position.x - before.position.x) > 0.001 || Math.abs(current.position.z - before.position.z) > 0.001
      if (!moved && !floor) return
      if (cancelled) {
        updateRoom(before.id, movedTo(before, before.position), { log: false, snapAxes: [] })
        return
      }
      const position = floor ? { ...current.position, y: floor.elevation + current.size.h / 2 } : current.position
      updateRoom(
        before.id,
        { ...movedTo(before, position), ...(floor ? { floorLevel: floor.level, floorId: floor.id } : {}) },
        { action: 'object.moved', previousValue: before, historySnapshot, snapAxes: result.snapAxes },
      )
      // Follow it, or it would vanish from a view that shows one storey.
      if (floor && selectedFloor !== 'all') {
        setSelectedFloor(floor.level)
        useCanvasStore.getState().selectRoom(before.id)
      }
    },
  }
}

/** Selected object one step along a plan axis (arrow keys): exact, one undo step. */
export function nudgeSelected(axis: PlanAxis, distance: number) {
  const { rooms, selectedId, updateRoom } = useCanvasStore.getState()
  const room = rooms.find((o) => o.id === selectedId)
  if (!room || !capabilitiesOf(room).canMove) return false
  updateRoom(room.id, movedTo(room, { ...room.position, [axis]: room.position[axis] + distance }), { action: 'object.moved', snapAxes: [] })
  return true
}
