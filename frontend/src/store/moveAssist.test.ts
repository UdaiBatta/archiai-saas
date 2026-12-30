import { describe, expect, it } from 'vitest'
import { guidesFor, resolveMove, type AssistBox } from './moveAssist'

const box = (id: string, x: number, z: number, w = 2, d = 2): AssistBox => ({ id, position: { x, z }, size: { w, d }, rotation: { y: 0 } })
const start = box('a', 0, 0)
const free = { lock: null, shift: false, typed: '' }

describe('moving with help', () => {
  it('follows the pointer when nothing is near', () => {
    expect(resolveMove(start, { ...free, to: { x: 1.23, z: 4.56 } }, [], 0.2)).toEqual({ position: { x: 1.23, z: 4.56 }, axis: null, snapAxes: ['x', 'z'] })
  })

  it('Shift keeps to the axis moved furthest along; X and Z choose one', () => {
    expect(resolveMove(start, { ...free, shift: true, to: { x: 1, z: -3 } }, [], 0.2)).toMatchObject({ position: { x: 0, z: -3 }, axis: 'z' })
    expect(resolveMove(start, { ...free, lock: 'x', to: { x: 1, z: -3 } }, [], 0.2)).toMatchObject({ position: { x: 1, z: 0 }, axis: 'x', snapAxes: ['x'] })
  })

  it('a typed distance is exact, in the direction of the drag, and never snapped', () => {
    const near = [box('b', 3.1, 0)]
    expect(resolveMove(start, { ...free, typed: '3.2', to: { x: 1, z: 0.2 } }, near, 0.5)).toEqual({ position: { x: 3.2, z: 0 }, axis: 'x', snapAxes: [] })
    expect(resolveMove(start, { ...free, typed: '3', to: { x: -1, z: 0 } }, [], 0.5).position.x).toBe(-3)
    expect(resolveMove(start, { ...free, typed: '-3', to: { x: -1, z: 0 } }, [], 0.5).position.x).toBe(3)
    // Half-typed: still following the pointer.
    expect(resolveMove(start, { ...free, typed: '-', to: { x: 1, z: 1 } }, [], 0.5).position).toEqual({ x: 1, z: 1 })
  })

  it('lines up with a far object, but not off a locked axis', () => {
    const far = [box('b', 5.1, 20, 4, 2)] // edges 3.1 and 7.1, centre 5.1
    expect(resolveMove(start, { ...free, to: { x: 4.0, z: 8 } }, far, 0.2).position.x).toBeCloseTo(4.1) // low edges
    expect(resolveMove(start, { ...free, to: { x: 5.0, z: 8 } }, far, 0.2).position.x).toBeCloseTo(5.1) // centres
    expect(resolveMove(start, { ...free, lock: 'z', to: { x: 4.0, z: 8 } }, far, 0.2).position).toEqual({ x: 0, z: 8 })
  })

  it('draws one guide per shared line, reaching across everything on it', () => {
    expect(guidesFor(box('a', 0, 0), [box('b', 1, 6, 4, 2), box('c', 9, 9)])).toEqual([{ axis: 'x', at: -1, from: -1, to: 7, centre: false }])
  })
})
