import type { RefObject } from 'react'
import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { useCanvasStore, type Room } from '../../store/canvasStore'
import { quarterTurnPlanSize } from '../../utils/quarterTurn'
import { EDITOR_PALETTE } from './editorPalette'
import { dragPlane, levelAt, type DragPlane } from './dragPlane'
import { useHandleMetres } from './HandleMark'
import { ALIGN_PX, startMove, type Move } from './moveSession'
import { useGripDrag } from './useGripDrag'
import { useViewSide } from './ViewLink'

type Axis = 'x' | 'y' | 'z'
const COLOR: Record<Axis, string> = { x: EDITOR_PALETTE.axisX, y: EDITOR_PALETTE.axisY, z: EDITOR_PALETTE.axisZ }
/** Turns an upright arrow onto its axis. */
const TURN: Record<Axis, [number, number, number]> = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] }
// Screen pixels from the object's edge: clear of the resize grips, then shaft and tip.
const GAP = 18
const LENGTH = 40
const TIP = 13

/**
 * Arrows on the selected object: drag one to move along that axis only. The
 * green one carries it to another storey. The object itself still drags
 * freely in the plane of the view.
 */
export function AxisArrows({ room, orbitRef, plan }: { room: Room; orbitRef: RefObject<{ enabled: boolean }>; plan: boolean }) {
  const metres = useHandleMetres()
  const side = useViewSide((s) => s.side)
  const storeys = useCanvasStore((s) => s.floors.length)
  const drag = useGripDrag<{ axis: Axis; room: Room; plane: DragPlane; move: Move }>(orbitRef, {
    move: ({ axis, room: from, plane, move }, event) => {
      const by = plane.moved(event)
      if (!by) return
      if (axis === 'y') move.toLevel(levelAt(from.floorLevel ?? 0, by.y))
      else move.to({ x: from.position.x + by.x, z: from.position.z + by.z }, false)
    },
    end: ({ move }, cancelled) => {
      move.end(cancelled)
      useCanvasStore.getState().setInteractionMode('select')
      useCanvasStore.getState().setPointerIntent('idle')
    },
  })
  const begin = (axis: Axis) => (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return
    const plane = dragPlane(event, event.point, axis === 'y')
    if (!plane) return
    drag.begin(event, { axis, room, plane, move: startMove(room, { lock: axis === 'y' ? null : axis, lift: axis === 'y', tolerance: metres(ALIGN_PX) }) })
    useCanvasStore.getState().setInteractionMode('move')
    useCanvasStore.getState().setPointerIntent('moving')
  }

  // An axis pointing straight at the viewer cannot be dragged along.
  const axes = (['x', 'y', 'z'] as const).filter((axis) =>
    axis === 'y' ? !plan && storeys > 1 : axis === 'x' ? side !== 'left' && side !== 'right' : side !== 'top' && side !== 'bottom')
  const px = metres(1)
  const world = quarterTurnPlanSize(room.size, room.rotation.y)
  const edge = { x: [world.w / 2, 0, 0], y: [0, 0, 0], z: [0, 0, world.d / 2] } as const
  return (
    <group position={[room.position.x, room.position.y + room.size.h / 2 + (plan ? 0.6 : 0.1), room.position.z]}>
      {axes.map((axis) => (
        <group key={axis} position={edge[axis]} rotation={TURN[axis]}>
          <mesh position={[0, (GAP + LENGTH / 2) * px, 0]} renderOrder={32} raycast={() => null}>
            <cylinderGeometry args={[1.4 * px, 1.4 * px, LENGTH * px, 8]} />
            <meshBasicMaterial color={COLOR[axis]} depthTest={false} transparent />
          </mesh>
          <mesh position={[0, (GAP + LENGTH + TIP / 2) * px, 0]} renderOrder={32} raycast={() => null}>
            <coneGeometry args={[(TIP / 2.2) * px, TIP * px, 16]} />
            <meshBasicMaterial color={COLOR[axis]} depthTest={false} transparent />
          </mesh>
          {/* The part that takes the pointer: thicker than what is drawn. */}
          <mesh
            name={`axis-${axis}`}
            position={[0, (GAP + (LENGTH + TIP) / 2) * px, 0]}
            {...drag.handlers}
            onPointerDown={begin(axis)}
          >
            <cylinderGeometry args={[9 * px, 9 * px, (LENGTH + TIP) * px, 8]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false} colorWrite={false} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  )
}
