import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { type Room, useCanvasStore, workArea } from '../../store/canvasStore'
import { capabilitiesOf, isEngineWall } from '../../store/componentRegistry'
import { hasCrossedMoveThreshold, objectPointerIntent, type InteractionMode, type PointerIntent } from '../../store/interactionModel'
import { roomOutline, type OutlinePoint } from '../../store/roomOutline'
import { wallRun } from '../../store/wallLines'
import type { PlanAxis } from '../../store/moveAssist'
import { resizeRoomFromPlanHandle, snappedCoord, type PlanPoint, type PlanResizeHandle } from './plan2dGeometry'
import { cloneRoom, planEditPatch } from './topViewModel'
import { startMove, type Move } from './moveSession'

interface Drag {
  pointerId: number
  from: { x: number; y: number }
  move: (point: PlanPoint, event: PointerEvent) => void
  end: (cancelled: boolean) => void
}

/** Wall moves snap to 5 cm, plot edges to half a metre (as in 3D). */
const WALL_STEP = 0.05
const step = (value: number, size: number) => Math.round(value / size) * size
const clamp = (value: number, lo: number, span: number) => Math.min(lo + span, Math.max(lo, value))

/**
 * Pointer editing for the light plan: the same store edits, snapping and undo
 * steps the 3D view makes, from plain SVG pointer events. One drag runs at a
 * time; the svg forwards move/up to it.
 */
export function useLightPlanDrag({ readOnly, toPlan, tolerance, svg }: {
  readOnly: boolean
  /** Metres within which a moved room lines up with another. */
  tolerance: number
  toPlan: (event: { clientX: number; clientY: number }) => PlanPoint
  svg: () => SVGSVGElement | null
}) {
  const drag = useRef<Drag | null>(null)
  const [plot, setPlot] = useState<{ w: number; d: number } | null>(null)

  const start = (event: PointerEvent, mode: InteractionMode, intent: PointerIntent, handlers: Pick<Drag, 'move' | 'end'>) => {
    event.stopPropagation()
    drag.current = { pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY }, ...handlers }
    useCanvasStore.getState().setInteractionMode(mode)
    useCanvasStore.getState().setPointerIntent(intent)
  }

  const finish = (cancelled: boolean) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    current.end(cancelled)
    useCanvasStore.getState().setInteractionMode('select')
    useCanvasStore.getState().setPointerIntent('idle')
  }

  useEffect(() => {
    const cancel = () => finish(true)
    window.addEventListener('archiai:cancel-canvas-interaction', cancel)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('archiai:cancel-canvas-interaction', cancel)
      window.removeEventListener('blur', cancel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finish only reads refs and the store
  }, [])

  /** Resize from `before`: preview without history, then one undo step or a full restore. */
  const edit = (before: Room, preview: (point: PlanPoint) => Partial<Room> | null) => {
    const historySnapshot = useCanvasStore.getState().createHistorySnapshot()
    return {
      move: (point: PlanPoint) => {
        const patch = preview(point)
        if (patch) useCanvasStore.getState().updateRoom(before.id, patch, { log: false })
      },
      end: (cancelled: boolean) => {
        const { rooms, updateRoom } = useCanvasStore.getState()
        const current = rooms.find((room) => room.id === before.id)
        const patch = current && planEditPatch(before, current)
        if (!patch) return
        if (cancelled) updateRoom(before.id, { position: before.position, size: before.size, polygonVertices: before.polygonVertices }, { log: false })
        else updateRoom(before.id, patch, { action: 'object.resized', previousValue: before, historySnapshot })
      },
    }
  }

  const beginObject = (room: Room, event: PointerEvent) => {
    if (readOnly || event.button !== 0) return
    const state = useCanvasStore.getState()
    const selected = state.selectedId === room.id
    const at = toPlan(event)

    const run = selected && isEngineWall(room) ? wallRun(state.rooms, room.id) : null
    if (run?.edges.length) {
      const base = state.rooms
      const historySnapshot = state.createHistorySnapshot()
      let delta = 0
      start(event, 'move', 'moving', {
        move: (point) => {
          const next = step(point[run.axis] - at[run.axis], WALL_STEP)
          if (next === delta) return
          delta = next
          useCanvasStore.getState().moveWallLine(room.id, delta, { base })
        },
        end: (cancelled) => useCanvasStore.getState().moveWallLine(room.id, cancelled ? 0 : delta, {
          base, commit: !cancelled && delta !== 0, historySnapshot,
        }),
      })
      return
    }

    const intent = objectPointerIntent(event.button, selected, capabilitiesOf(room))
    if (intent === 'idle') return
    if (intent === 'selecting') {
      event.stopPropagation()
      state.selectRoom(room.id)
      return
    }
    beginMove(room, event, null)
  }

  /** Move `room` once the pointer has really moved, free or along one axis. */
  const beginMove = (room: Room, event: PointerEvent, lock: PlanAxis | null) => {
    const at = toPlan(event)
    const from = { x: event.clientX, y: event.clientY }
    let moving: Move | null = null
    start(event, 'select', 'pendingMove', {
      move: (point, now) => {
        if (!moving) {
          if (!hasCrossedMoveThreshold(from, { x: now.clientX, y: now.clientY })) return
          moving = startMove(room, { lock, tolerance })
          useCanvasStore.getState().setInteractionMode('move')
          useCanvasStore.getState().setPointerIntent('moving')
        }
        moving.to({ x: room.position.x + point.x - at.x, z: room.position.z + point.z - at.z }, now.shiftKey)
      },
      end: (cancelled) => moving?.end(cancelled),
    })
  }
  const beginAxis = (room: Room, axis: PlanAxis) => (event: PointerEvent) => {
    if (event.button === 0) beginMove(room, event, axis)
  }

  const beginResize = (room: Room, handle: PlanResizeHandle) => (event: PointerEvent) => {
    if (event.button !== 0) return
    const before = cloneRoom(room)
    start(event, 'resize', 'resizing', edit(before, (point) => {
      const { snapToGrid, gridSize, floors } = useCanvasStore.getState()
      return resizeRoomFromPlanHandle({
        room: before, handle, point, snapToGrid, gridSize,
        footprint: workArea(floors.find((floor) => floor.level === (before.floorLevel ?? 0))?.footprint),
      })
    }))
  }

  /** Drag point `index` of `points`: the room's outline, or the outline with a new point added on an edge. */
  const beginShape = (room: Room, index: number, points: OutlinePoint[]) => (event: PointerEvent) => {
    if (event.button !== 0) return
    const before = cloneRoom(room)
    const historySnapshot = useCanvasStore.getState().createHistorySnapshot()
    start(event, 'resize', 'resizing', {
      move: (point) => {
        const { snapToGrid, gridSize, floors, setRoomOutline } = useCanvasStore.getState()
        const area = workArea(floors.find((floor) => floor.level === (room.floorLevel ?? 0))?.footprint)
        const x = snappedCoord(point.x, snapToGrid, gridSize)
        const z = snappedCoord(point.z, snapToGrid, gridSize)
        const next = area ? { x: clamp(x, area.x, area.w), z: clamp(z, area.z, area.d) } : { x, z }
        // The store refuses an outline that crosses itself: the point then stays at its last good place.
        setRoomOutline(room.id, points.map((p, i) => (i === index ? next : p)), { log: false })
      },
      end: (cancelled) => {
        const { rooms, setRoomOutline } = useCanvasStore.getState()
        const current = rooms.find((r) => r.id === room.id)
        if (!current || JSON.stringify(roomOutline(current)) === JSON.stringify(roomOutline(before))) return
        if (cancelled) setRoomOutline(room.id, roomOutline(before), { log: false })
        else setRoomOutline(room.id, roomOutline(current), { previousValue: before, historySnapshot, commit: true })
      },
    })
  }

  /** Drag the plot's east edge, south edge or their corner; one undo step on release. */
  const beginPlot = (axis: 'w' | 'd' | 'both', plotRect: { x: number; z: number; w: number; d: number }) => (event: PointerEvent) => {
    if (event.button !== 0) return
    const historySnapshot = useCanvasStore.getState().createHistorySnapshot()
    let next: { w: number; d: number } | null = null
    start(event, 'resize', 'resizing', {
      move: (point) => {
        next = {
          w: axis === 'd' ? plotRect.w : Math.max(1, step(point.x - plotRect.x, 0.5)),
          d: axis === 'w' ? plotRect.d : Math.max(1, step(point.z - plotRect.z, 0.5)),
        }
        setPlot(next)
      },
      end: (cancelled) => {
        setPlot(null)
        if (next && !cancelled) useCanvasStore.getState().setPlotSize(next.w, next.d, { historySnapshot })
      },
    })
  }

  return {
    /** The plot size being dragged, before it is committed. */
    plot,
    start,
    beginObject,
    beginAxis,
    beginResize,
    beginShape,
    beginPlot,
    svgHandlers: {
      onPointerMove: (event: PointerEvent) => {
        const current = drag.current
        if (current?.pointerId !== event.pointerId) return
        // Captured only once it is a drag: capture would send the clicks of a
        // double-click to the svg instead of the point under them.
        if (Math.hypot(event.clientX - current.from.x, event.clientY - current.from.y) > 3) svg()?.setPointerCapture?.(event.pointerId)
        current.move(toPlan(event), event)
      },
      onPointerUp: (event: PointerEvent) => {
        if (drag.current?.pointerId === event.pointerId) finish(false)
      },
      onPointerCancel: (event: PointerEvent) => {
        if (drag.current?.pointerId === event.pointerId) finish(true)
      },
    },
  }
}
