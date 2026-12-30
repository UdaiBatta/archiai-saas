/**
 * Which way the camera looks, and turning it to face something: the maths
 * behind the view cube, the side views (elevations) and the plane a drag
 * works in. Kept free of React/three so it is testable without WebGL.
 *
 * World axes: x = east (plan right), z = south (plan down), y = up.
 */
import type { ScreenEdge } from './orientationModel'

export type Vec3 = [number, number, number]
/** A view from one of the plan's edges, from above, or from below. */
export type CubeFace = ScreenEdge | 'above' | 'below'

/** Azimuth/polar angles as OrbitControls uses them: theta 0 = from +z, phi 0 = from above. */
export interface ViewAngles {
  theta: number
  phi: number
}

const HALF_PI = Math.PI / 2
const SIDE_THETA: Record<ScreenEdge, number> = { bottom: 0, right: HALF_PI, top: Math.PI, left: -HALF_PI }

export const FACE_ANGLES: Record<CubeFace, ViewAngles> = {
  bottom: { theta: SIDE_THETA.bottom, phi: HALF_PI },
  right: { theta: SIDE_THETA.right, phi: HALF_PI },
  top: { theta: SIDE_THETA.top, phi: HALF_PI },
  left: { theta: SIDE_THETA.left, phi: HALF_PI },
  above: { theta: 0, phi: 0 },
  below: { theta: 0, phi: Math.PI },
}

/** Angles of the direction from the target to the camera. */
export function anglesOf([x, y, z]: Vec3): ViewAngles {
  const length = Math.hypot(x, y, z) || 1
  return { theta: Math.atan2(x, z), phi: Math.acos(Math.min(1, Math.max(-1, y / length))) }
}

/** `angle` moved by whole turns to within half a turn of `near`: the short way round. */
export const nearestTurn = (angle: number, near: number) => angle - Math.round((angle - near) / (2 * Math.PI)) * 2 * Math.PI

/** The plan edge the camera looks from when it is level with the building and square to it, else null. */
export function sideOf({ theta, phi }: ViewAngles, toleranceDeg = 1.5): ScreenEdge | null {
  const tolerance = (toleranceDeg * Math.PI) / 180
  if (Math.abs(phi - HALF_PI) > tolerance) return null
  const edges = Object.keys(SIDE_THETA) as ScreenEdge[]
  return edges.find((edge) => Math.abs(nearestTurn(SIDE_THETA[edge], theta) - theta) <= tolerance) ?? null
}

/**
 * The plane a drag moves in: the ground, unless the camera looks along it.
 * Level with the building the ground is edge-on, so the pointer works in the
 * upright plane facing the camera: one plan axis across, height up.
 */
export type WorkPlane = 'ground' | 'xy' | 'zy'
export function workPlane([x, y, z]: Vec3): WorkPlane {
  const length = Math.hypot(x, y, z) || 1
  if (Math.abs(y) / length > 0.2) return 'ground'
  return Math.abs(z) >= Math.abs(x) ? 'xy' : 'zy'
}

/**
 * CSS transform that turns an HTML cube the way the camera sees the world.
 * `e` is the camera's inverse world matrix (column-major). CSS y points down,
 * so y flips on the way in and out.
 */
export function cubeTransform(e: ArrayLike<number>): string {
  const n = (value: number) => (Math.abs(value) < 1e-6 ? 0 : Number(value.toFixed(5)))
  return `matrix3d(${[
    n(e[0]), n(-e[1]), n(e[2]), 0,
    n(-e[4]), n(e[5]), n(-e[6]), 0,
    n(e[8]), n(-e[9]), n(e[10]), 0,
    0, 0, 0, 1,
  ].join(',')})`
}
