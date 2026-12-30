import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { FACE_ANGLES, anglesOf, cubeTransform, nearestTurn, sideOf, workPlane } from './viewDirection'

describe('view direction', () => {
  it('names the side only when level with the building and square to it', () => {
    expect(sideOf(anglesOf([0, 0, 10]))).toBe('bottom')
    expect(sideOf(anglesOf([10, 0, 0]))).toBe('right')
    expect(sideOf(anglesOf([0, 0, -10]))).toBe('top')
    // atan2 can say -180 for the far side as well as +180.
    expect(sideOf(anglesOf([-0.001, 0, -10]))).toBe('top')
    expect(sideOf(anglesOf([-10, 0, 0]))).toBe('left')
    expect(sideOf(anglesOf([10, 10, 10]))).toBeNull()
    expect(sideOf(anglesOf([3, 0, 10]))).toBeNull()
    expect(sideOf(anglesOf([0.6, 0.6, 10]), 5)).toBe('bottom')
  })

  it('agrees with three.js on where each face looks from', () => {
    for (const [face, x, y, z] of [['bottom', 0, 0, 1], ['right', 1, 0, 0], ['top', 0, 0, -1], ['left', -1, 0, 0], ['above', 0, 1, 0], ['below', 0, -1, 0]] as const) {
      const { theta, phi } = FACE_ANGLES[face]
      const at = new THREE.Vector3().setFromSphericalCoords(1, phi, theta)
      expect(at.distanceTo(new THREE.Vector3(x, y, z)), face).toBeLessThan(1e-9)
    }
  })

  it('turns the short way round', () => {
    expect(nearestTurn(-Math.PI / 2, Math.PI)).toBeCloseTo((3 * Math.PI) / 2)
    expect(nearestTurn(0.1, 0)).toBeCloseTo(0.1)
  })

  it('works on the ground from above and in the facing upright plane from the side', () => {
    expect(workPlane([1, 1, 1])).toBe('ground')
    expect(workPlane([0, 0, 1])).toBe('xy')
    expect(workPlane([1, 0.05, 0.2])).toBe('zy')
  })

  it('shows the cube face the camera is looking at', () => {
    const camera = new THREE.PerspectiveCamera()
    camera.position.set(0, 0, 10)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    expect(cubeTransform(camera.matrixWorldInverse.elements)).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)')
  })
})
