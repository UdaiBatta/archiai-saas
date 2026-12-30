import { beforeEach, describe, expect, it } from 'vitest'
import { useCanvasStore, type CanvasLayout, type Room } from './canvasStore'
import { canvasObjectsToLayoutPlan, layoutPlanToCanvas } from '../services/mvpLayoutAdapter'

const object = (id: string, objectType: Room['objectType'], floorLevel: number, y: number, h: number): Room => ({
  id, label: id, objectType, floorLevel, floorId: `floor_${floorLevel}`, position: { x: 2, y, z: 2 }, size: { w: 2, h, d: 2 }, rotation: { x: 0, y: 0, z: 0 }, color: '#fff',
})
const plot = { x: 0, z: 0, w: 10, d: 10 }
const layout: CanvasLayout = {
  version: '1.0', metadata: {}, building: { floorHeight: 3 }, rooms: [],
  floors: [
    { id: 'floor_0', name: 'Ground', level: 0, elevation: 0, footprint: plot, rooms: [object('living', 'room', 0, 1.5, 3), object('low', 'room', 0, 1.2, 2.4)] },
    { id: 'floor_1', name: 'First', level: 1, elevation: 3, footprint: plot, rooms: [object('bed', 'room', 1, 4.5, 3), object('window', 'window', 1, 4.5, 1.2), object('table', 'furniture', 1, 3.4, 0.8)] },
  ],
} as unknown as CanvasLayout
const state = () => useCanvasStore.getState()
const heightOf = (id: string) => { const o = state().rooms.find((r) => r.id === id)!; return [Number(o.position.y.toFixed(3)), Number(o.size.h.toFixed(3))] }

beforeEach(() => state().loadLayout(layout))

describe('floor height', () => {
  it('restacks storeys: full-height objects grow, the rest keep their height off the floor', () => {
    state().setFloorHeight(3.6)
    expect(state().floors.map((f) => f.elevation)).toEqual([0, 3.6])
    expect(heightOf('living')).toEqual([1.8, 3.6])
    expect(heightOf('low')).toEqual([1.2, 2.4])
    expect(heightOf('bed')).toEqual([5.4, 3.6])
    expect(heightOf('window')).toEqual([5.1, 1.2])
    expect(heightOf('table')).toEqual([4, 0.8])
    state().undo()
    expect(heightOf('bed')).toEqual([4.5, 3])
    expect(state().floorHeight).toBe(3)
  })

  it('a drag through other heights leaves them alone and is one undo step', () => {
    const before = state().createHistorySnapshot()
    // Passing 2.4 must not turn the low room into a full-height one.
    for (const h of [2.7, 2.4, 2.9, 3.4]) state().setFloorHeight(h, { log: false, historySnapshot: before })
    state().setFloorHeight(3.4, { historySnapshot: before })
    expect(heightOf('low')).toEqual([1.2, 2.4])
    expect(state().past).toHaveLength(1)
  })

  it('stays inside what the server accepts', () => {
    state().setFloorHeight(40)
    expect(state().floorHeight).toBe(6)
  })

  it('survives the trip to the server and back', () => {
    state().setFloorHeight(3.6)
    const plan = canvasObjectsToLayoutPlan(state().rooms, plot, 'east', [], undefined, state().floorHeight)
    expect(plan.floor_height_m).toBe(3.6)
    const back = layoutPlanToCanvas(plan)
    expect(back.building?.floorHeight).toBe(3.6)
    expect(back.floors?.[1].elevation).toBe(3.6)
    expect(canvasObjectsToLayoutPlan(state().rooms, plot, 'east')).not.toHaveProperty('floor_height_m')
  })
})
