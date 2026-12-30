import { useEffect, useRef } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import type { RefObject } from 'react'
import {
  type CanvasHistorySnapshot,
  type Room,
  useCanvasStore,
} from '../../store/canvasStore'
import { capabilitiesOf } from '../../store/componentRegistry'
import { isPrimaryPointerButton } from '../../store/interactionModel'
import {
  CORNER_RESIZE_HANDLES,
  cornerHandlePosition,
  resizeRoomFromWorldCorner,
  type CornerResizeHandle,
} from './resizeHandleGeometry'
import { HANDLE_PX, HandleMark, useHandleMetres } from './HandleMark'
import { dragPlane, type DragPlane } from './dragPlane'

interface OrbitHandle {
  enabled: boolean
}

interface ResizeHandlesProps {
  room: Room
  orbitRef: RefObject<OrbitHandle>
  readOnly?: boolean
}

interface ActiveResize {
  pointerId: number
  handle: CornerResizeHandle
  startRoom: Room
  historySnapshot: CanvasHistorySnapshot
  corner: { x: number; z: number }
  drag: DragPlane
}

function cloneRoomForResize(room: Room): Room {
  return {
    ...room,
    position: { ...room.position },
    size: { ...room.size },
    rotation: { ...room.rotation },
  }
}

export function ResizeHandles({
  room,
  orbitRef,
  readOnly = false,
}: ResizeHandlesProps) {
  const activeResizeRef = useRef<ActiveResize | null>(null)
  const updateRoom = useCanvasStore((s) => s.updateRoom)
  const setInteractionMode = useCanvasStore((s) => s.setInteractionMode)
  const setPointerIntent = useCanvasStore((s) => s.setPointerIntent)
  const floors = useCanvasStore((s) => s.floors)
  const definition = capabilitiesOf(room)
  const metres = useHandleMetres()
  const footprint = floors.find((floor) => floor.level === room.floorLevel)?.footprint

  useEffect(() => {
    if (readOnly) return
    const cancelInteraction = () => {
      const active = activeResizeRef.current
      if (active) {
        updateRoom(
          room.id,
          { size: active.startRoom.size, position: active.startRoom.position },
          { log: false },
        )
      }
      activeResizeRef.current = null
      if (orbitRef.current) orbitRef.current.enabled = true
      setInteractionMode('select')
      setPointerIntent('idle')
    }

    window.addEventListener('archiai:cancel-canvas-interaction', cancelInteraction)
    window.addEventListener('blur', cancelInteraction)
    window.addEventListener('lostpointercapture', cancelInteraction, true)
    return () => {
      window.removeEventListener('archiai:cancel-canvas-interaction', cancelInteraction)
      window.removeEventListener('blur', cancelInteraction)
      window.removeEventListener('lostpointercapture', cancelInteraction, true)
    }
  }, [readOnly, room.id, updateRoom, setInteractionMode, setPointerIntent, orbitRef])

  if (readOnly || !definition.canResize) return null

  const handlePointerDown =
    (handle: CornerResizeHandle) => (event: ThreeEvent<PointerEvent>) => {
      if (!isPrimaryPointerButton(event.button)) return
      event.stopPropagation()

      const drag = dragPlane(event, event.point)
      if (!drag) return

      activeResizeRef.current = {
        pointerId: event.pointerId,
        handle,
        startRoom: cloneRoomForResize(room),
        historySnapshot: useCanvasStore.getState().createHistorySnapshot(),
        corner: cornerHandlePosition(room, handle),
        drag,
      }
      if (orbitRef.current) orbitRef.current.enabled = false
      setInteractionMode('resize')
      setPointerIntent('resizing')
      const target = event.target as EventTarget & {
        setPointerCapture?: (pointerId: number) => void
      }
      target.setPointerCapture?.(event.pointerId)
    }

  const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
    const active = activeResizeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.stopPropagation()

    const by = active.drag.moved(event)
    if (!by) return

    const state = useCanvasStore.getState()
    const { size, position } = resizeRoomFromWorldCorner({
      room: active.startRoom,
      handle: active.handle,
      point: { x: active.corner.x + by.x, z: active.corner.z + by.z },
      snapToGrid: state.snapToGrid,
      gridSize: state.gridSize,
      footprint,
    })

    updateRoom(room.id, { size, position }, { log: false })
  }

  const finishResize = (event: ThreeEvent<PointerEvent>) => {
    const active = activeResizeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    event.stopPropagation()
    if (orbitRef.current) orbitRef.current.enabled = true

    const current = useCanvasStore.getState().rooms.find((candidate) => candidate.id === room.id)
    if (current) {
      const cancelled = event.type === 'pointercancel'
      const changed =
        Math.abs(current.size.w - active.startRoom.size.w) > 0.001 ||
        Math.abs(current.size.h - active.startRoom.size.h) > 0.001 ||
        Math.abs(current.size.d - active.startRoom.size.d) > 0.001 ||
        Math.abs(current.position.x - active.startRoom.position.x) > 0.001 ||
        Math.abs(current.position.z - active.startRoom.position.z) > 0.001
      if (changed && cancelled) {
        updateRoom(
          room.id,
          { size: active.startRoom.size, position: active.startRoom.position },
          { log: false },
        )
      } else if (changed) {
        updateRoom(
          room.id,
          { size: current.size, position: current.position },
          {
            action: 'object.resized',
            previousValue: active.startRoom,
            historySnapshot: active.historySnapshot,
          },
        )
      }
    }

    const target = event.target as EventTarget & {
      releasePointerCapture?: (pointerId: number) => void
    }
    activeResizeRef.current = null
    target.releasePointerCapture?.(event.pointerId)
    setInteractionMode('select')
    setPointerIntent('idle')
  }

  const y = room.position.y + room.size.h / 2 + 0.08

  return (
    <group>
      {CORNER_RESIZE_HANDLES.map((handle) => {
        const position = cornerHandlePosition(room, handle)
        return (
          <HandleMark
            key={handle.key}
            name={`resize-handle-${room.id}-${handle.key}`}
            position={[position.x, y, position.z]}
            size={metres(HANDLE_PX.corner)}
            onPointerDown={handlePointerDown(handle)}
            onPointerMove={handlePointerMove}
            onPointerUp={finishResize}
            onPointerCancel={finishResize}
          />
        )
      })}
    </group>
  )
}
