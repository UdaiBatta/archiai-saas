import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { useCanvasStore } from '../../store/canvasStore'
import { derivePlanBounds } from './plan2dGeometry'
import { PlanCanvas } from './PlanCanvas'

const graphics = vi.hoisted(() => ({ level: 'none' }))
vi.mock('../../utils/graphics', () => ({ graphicsLevel: () => graphics.level }))
vi.mock('./Canvas3D', () => ({ Canvas3D: () => { throw new Error('no context') } }))

const PLOT = { x: 0, z: 0, w: 20, d: 16 }
const FIT = derivePlanBounds(PLOT, [])
const BOX = { ...FIT, z: FIT.z - FIT.d * 0.12, d: FIT.d * 1.24 }
const PX = 20 // the drawing is shown at 20 px per metre
const screenPoint = (x: number, z: number) => ({ clientX: (x - BOX.x) * PX, clientY: (z - BOX.z) * PX, button: 0, pointerId: 1 })
const roomNow = () => useCanvasStore.getState().rooms.find((r) => r.objectType === 'room')!

const show = (props = {}) => render(<MemoryRouter><PlanCanvas {...props} /></MemoryRouter>)
/** Press on an element, drag across the drawing, release. */
const dragFrom = (element: Element, from: [number, number], to: [number, number], release = 'pointerUp' as 'pointerUp' | 'pointerCancel') => {
  fireEvent.pointerDown(element, screenPoint(...from))
  fireEvent.pointerMove(element, screenPoint((from[0] + to[0]) / 2, (from[1] + to[1]) / 2))
  fireEvent.pointerMove(element, screenPoint(...to))
  fireEvent[release](element, screenPoint(...to))
}

beforeEach(() => {
  graphics.level = 'none'
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, right: BOX.w * PX, bottom: BOX.d * PX, width: BOX.w * PX, height: BOX.d * PX, x: 0, y: 0, toJSON: () => ({}),
  })
  const store = useCanvasStore.getState()
  store.clearLayout()
  useCanvasStore.setState((s) => ({ floors: s.floors.map((floor) => ({ ...floor, footprint: PLOT })) }))
  store.setViewMode('floor_plan')
  store.addObjectAt('room', 8, 8)
  useCanvasStore.setState({ snapToGrid: false, placementMode: null, selectedId: null, past: [], future: [] } as never)
})

describe('light plan', () => {
  it('selects on the first press, then moves the room as one undo step', () => {
    show()
    const object = screen.getByTestId(`light-object-${roomNow().id}`)
    const { position } = roomNow()
    fireEvent.pointerDown(object, screenPoint(8, 8))
    expect(useCanvasStore.getState().selectedId).toBe(roomNow().id)

    dragFrom(object, [8, 8], [11, 6])
    expect(roomNow().position.x).toBeCloseTo(position.x + 3, 1)
    expect(roomNow().position.z).toBeCloseTo(position.z - 2, 1)
    useCanvasStore.getState().undo()
    expect(roomNow().position).toEqual(position)
  })

  it('puts the room back when a drag is cancelled', () => {
    show()
    const object = screen.getByTestId(`light-object-${roomNow().id}`)
    const { position } = roomNow()
    fireEvent.pointerDown(object, screenPoint(8, 8))
    dragFrom(object, [8, 8], [11, 6], 'pointerCancel')
    expect(roomNow().position).toEqual(position)
  })

  it('resizes from a corner and reshapes from an edge midpoint', () => {
    useCanvasStore.getState().selectRoom(roomNow().id)
    show()
    const { position: p, size: s } = roomNow()
    dragFrom(screen.getByTestId('light-resize-se'), [p.x + s.w / 2, p.z + s.d / 2], [p.x + s.w / 2 + 1, p.z + s.d / 2 + 2])
    expect(roomNow().size.w).toBeCloseTo(s.w + 1, 1)
    expect(roomNow().size.d).toBeCloseTo(s.d + 2, 1)

    const r = roomNow()
    dragFrom(screen.getByTestId('light-midpoint-0'), [r.position.x, r.position.z - r.size.d / 2], [r.position.x, r.position.z - r.size.d / 2 - 1])
    expect(roomNow().polygonVertices).toHaveLength(5)
  })

  it('places the armed object where the plan is clicked, and drags the plot edge', () => {
    show()
    const drawing = screen.getByTestId('light-plan')
    const before = useCanvasStore.getState().rooms.filter((r) => r.objectType === 'furniture').length
    useCanvasStore.getState().setPlacementMode('furniture')
    fireEvent.pointerDown(drawing, screenPoint(15, 12))
    expect(useCanvasStore.getState().rooms.filter((r) => r.objectType === 'furniture')).toHaveLength(before + 1)

    dragFrom(screen.getByTestId('light-plot-w'), [20, 8], [23, 8])
    expect(useCanvasStore.getState().floors[0].footprint?.w).toBe(23)
  })

  it('changes nothing when read-only', () => {
    show({ readOnly: true })
    const before = roomNow()
    dragFrom(screen.getByTestId(`light-object-${before.id}`), [8, 8], [12, 8])
    expect(roomNow()).toEqual(before)
    expect(useCanvasStore.getState().selectedId).toBeNull()
    expect(screen.queryByTestId('light-plot-w')).toBeNull()
  })

  it('stands in for 3D, saying why, when there is no 3D or it crashes', async () => {
    useCanvasStore.getState().setViewMode('3d')
    const { unmount } = show()
    expect(screen.getByText(/cannot show 3D/)).toBeTruthy()
    unmount()

    graphics.level = 'good'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    show()
    expect(await screen.findByText(/3D view stopped working/)).toBeTruthy()
    expect(screen.getByTestId('light-plan')).toBeTruthy()
  })
})
