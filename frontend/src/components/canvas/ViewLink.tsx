import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { create } from 'zustand'
import type { ScreenEdge } from './orientationModel'
import { anglesOf, cubeTransform, nearestTurn, sideOf, type ViewAngles } from './viewDirection'
import { prefersReducedMotion, smoother } from './viewTransition'

const TURN_MS = 480
/** Released this close to square, an orthographic view settles onto the elevation. */
const SETTLE_DEG = 5
/** How fast a drag's glide dies out, per second. */
const GLIDE_DECAY = 12

/** The plan edge being looked at square on, or null: side views draw the levels. */
export const useViewSide = create<{ side: ScreenEdge | null }>(() => ({ side: null }))

export interface ViewLinkApi {
  /** Turn to face a direction, keeping the target, distance and zoom. */
  look: (to: ViewAngles) => void
  /** A quarter turn round the building. */
  turn: (step: 1 | -1) => void
  /** Turn by a dragged amount (radians). */
  orbitBy: (theta: number, phi: number) => void
}

interface Controls extends THREE.EventDispatcher<{ start: object; end: object }> {
  target: THREE.Vector3
  enableDamping: boolean
  dampingFactor: number
  update: () => void
}

interface Turn {
  from: ViewAngles
  to: ViewAngles
  startedAt: number
}

/** Inside <Canvas>: turns the camera for the view cube and turns the cube with the camera. */
export function ViewLink({ apiRef, cubeRef, enabled }: { apiRef: Ref<ViewLinkApi>; cubeRef: RefObject<HTMLElement>; enabled: boolean }) {
  const get = useThree((s) => s.get)
  const invalidate = useThree((s) => s.invalidate)
  const controls = useThree((s) => s.controls) as unknown as Controls | null
  const turn = useRef<Turn | null>(null)

  const angles = () => {
    const { camera } = get()
    return anglesOf(camera.position.clone().sub(controls!.target).toArray() as [number, number, number])
  }
  const aim = ({ theta, phi }: ViewAngles) => {
    const { camera } = get()
    const distance = camera.position.distanceTo(controls!.target)
    // OrbitControls keeps clear of the poles too: straight up has no "north".
    const spherical = new THREE.Spherical(distance, phi, theta).makeSafe()
    camera.position.setFromSpherical(spherical).add(controls!.target)
    controls!.update()
    invalidate()
  }
  const stop = () => {
    if (!turn.current) return
    turn.current = null
    if (controls) controls.enableDamping = true
  }
  const look = (to: ViewAngles) => {
    if (!controls) return
    const from = angles()
    // Up to half a turn, so a second quick quarter turn keeps going the same way.
    const goal = { theta: nearestTurn(to.theta, turn.current ? turn.current.to.theta : from.theta), phi: to.phi }
    // Damping off, then one update: spends what is left of the last drag's
    // glide, which would otherwise push the view off square afterwards.
    controls.enableDamping = false
    controls.update()
    turn.current = { from, to: goal, startedAt: prefersReducedMotion() ? -Infinity : performance.now() }
    invalidate()
  }

  useImperativeHandle(apiRef, () => ({
    look,
    turn: (step) => {
      if (!controls) return
      // Quick presses add up: go on from where the running turn will end.
      const now = turn.current?.to ?? angles()
      look({ theta: now.theta + step * (Math.PI / 2), phi: now.phi })
    },
    orbitBy: (theta, phi) => {
      if (!controls) return
      stop()
      const now = angles()
      aim({ theta: now.theta + theta, phi: Math.min(Math.PI, Math.max(0, now.phi + phi)) })
    },
  }))

  useEffect(() => {
    if (!controls || !enabled) return
    const settle = () => {
      if (!(get().camera as THREE.OrthographicCamera).isOrthographicCamera) return
      const now = angles()
      const side = sideOf(now, SETTLE_DEG)
      if (side && !sideOf(now, 0.01)) look({ theta: Math.round(now.theta / (Math.PI / 2)) * (Math.PI / 2), phi: Math.PI / 2 })
    }
    controls.addEventListener('start', stop)
    controls.addEventListener('end', settle)
    return () => {
      controls.removeEventListener('start', stop)
      controls.removeEventListener('end', settle)
      stop()
    }
  }, [controls, enabled])
  useEffect(() => () => useViewSide.setState({ side: null }), [])

  useFrame(({ camera }, delta) => {
    // OrbitControls damps per frame: at 10 fps its glide would last for seconds.
    if (controls) controls.dampingFactor = 1 - Math.exp(-GLIDE_DECAY * delta)
    if (turn.current && controls) {
      const { from, to, startedAt } = turn.current
      const t = Math.min(1, (performance.now() - startedAt) / TURN_MS)
      const k = smoother(t)
      aim({ theta: from.theta + (to.theta - from.theta) * k, phi: from.phi + (to.phi - from.phi) * k })
      if (t >= 1) stop()
    }
    if (cubeRef.current) {
      camera.updateMatrixWorld()
      cubeRef.current.style.transform = cubeTransform(camera.matrixWorldInverse.elements)
    }
    const side = enabled && controls && !turn.current ? sideOf(angles()) : null
    if (side !== useViewSide.getState().side) useViewSide.setState({ side })
  })
  return null
}
