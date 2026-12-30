import * as THREE from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { useCanvasStore } from '../../store/canvasStore'
import type { PlanAxis } from '../../store/moveAssist'
import { workPlane } from './viewDirection'

const NORMAL = { ground: new THREE.Vector3(0, 1, 0), xy: new THREE.Vector3(0, 0, 1), zy: new THREE.Vector3(1, 0, 0) }

/**
 * Follows the pointer in the plane the view works in (see workPlane): the
 * ground from above, the facing upright plane in a side view, where `up` is
 * the height dragged and only `across` can move. `upright` asks for a facing
 * upright plane whatever the view. Null when the ray misses.
 */
export function dragPlane(event: ThreeEvent<PointerEvent>, through: THREE.Vector3, upright = false) {
  const looking = event.camera.getWorldDirection(new THREE.Vector3())
  const kind = workPlane(upright ? [looking.x, 0, looking.z] : looking.toArray())
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(NORMAL[kind], through)
  const start = event.ray.intersectPlane(plane, new THREE.Vector3())
  if (!start) return null
  return {
    across: (kind === 'xy' ? 'x' : kind === 'zy' ? 'z' : null) as PlanAxis | null,
    moved: (now: ThreeEvent<PointerEvent>) => now.ray.intersectPlane(plane, new THREE.Vector3())?.sub(start) ?? null,
  }
}
export type DragPlane = NonNullable<ReturnType<typeof dragPlane>>

/** The storey whose floor is nearest to `up` metres above (or below) the floor at `level`. */
export function levelAt(level: number, up: number): number {
  const { floors } = useCanvasStore.getState()
  const from = floors.find((floor) => floor.level === level)?.elevation ?? 0
  return floors.reduce((best, floor) => (Math.abs(floor.elevation - from - up) < Math.abs(best.elevation - from - up) ? floor : best), floors[0]).level
}
