import { useEffect } from 'react'
import * as THREE from 'three'
import { Edges } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useCanvasStore } from '../../store/canvasStore'
import { COMPONENT_REGISTRY } from '../../store/componentRegistry'
import { EDITOR_PALETTE } from './editorPalette'
import { usePlacementPoint } from './placementDrag'

/**
 * While a placement tool is armed, a translucent copy of the object follows
 * the pointer over the active floor, so the user sees where it will land.
 */
export function PlacementGhost() {
  const elevation = useCanvasStore((s) => {
    const level = s.selectedFloor === 'all' ? 0 : s.selectedFloor
    return (s.floors.find((floor) => floor.level === level) ?? s.floors[0])?.elevation ?? 0
  })
  const { gl, camera, raycaster, invalidate } = useThree()
  const ghost = usePlacementPoint(() => gl.domElement, (event) => {
    const rect = gl.domElement.getBoundingClientRect()
    const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
    if (!inside) return null
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    const hit = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation), new THREE.Vector3())
    return hit ? { x: hit.x, z: hit.z } : null
  })
  useEffect(() => invalidate(), [ghost?.point, invalidate])

  if (!ghost) return null
  const { w, h, d } = COMPONENT_REGISTRY[ghost.mode].defaultSize
  return (
    <mesh position={[ghost.point.x, elevation + h / 2, ghost.point.z]} raycast={() => null} renderOrder={5}>
      <boxGeometry args={[w, h, d]} />
      <meshBasicMaterial color={EDITOR_PALETTE.selection} transparent opacity={0.28} depthWrite={false} />
      <Edges color={EDITOR_PALETTE.selection} />
    </mesh>
  )
}
