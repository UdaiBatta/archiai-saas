import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { create } from 'zustand'
import { useCanvasStore, type CanvasObjectType } from '../../store/canvasStore'
import type { PlanPoint } from './plan2dGeometry'

/** True while an object is being dragged from a button onto the drawing. */
export const usePlacementDrag = create<{ dragging: boolean; setDragging: (on: boolean) => void }>((set) => ({
  dragging: false,
  setDragging: (dragging) => set({ dragging }),
}))

/**
 * Props for a button that both arms placement on click and lets the user drag
 * the object straight onto the drawing: leaving the button with the mouse
 * held starts a drag, and releasing over the drawing drops it there.
 */
export function dragToPlace(type: CanvasObjectType, onStart?: () => void) {
  let pressed = false
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      pressed = event.button === 0
    },
    onPointerUp: () => {
      pressed = false
    },
    onPointerLeave: (event: ReactPointerEvent) => {
      if (!pressed || (event.buttons & 1) === 0) return
      pressed = false
      onStart?.()
      useCanvasStore.getState().setPlacementMode(type)
      usePlacementDrag.getState().setDragging(true)
    },
  }
}

/**
 * Where the armed object would land, following the pointer over the drawing.
 * Ends a drag-to-place too: release over the drawing places the object,
 * anywhere else cancels. `pointAt` gives the plan point under the pointer, or
 * null outside the drawing.
 */
export function usePlacementPoint(element: () => Element | null, pointAt: (event: PointerEvent) => PlanPoint | null) {
  const mode = useCanvasStore((s) => s.placementMode)
  const [point, setPoint] = useState<PlanPoint | null>(null)
  const live = useRef({ element, pointAt })
  live.current = { element, pointAt }

  useEffect(() => {
    if (!mode) {
      setPoint(null)
      return
    }
    const onMove = (event: PointerEvent) => setPoint(live.current.pointAt(event))
    const onUp = (event: PointerEvent) => {
      const drag = usePlacementDrag.getState()
      if (!drag.dragging) return
      drag.setDragging(false)
      const state = useCanvasStore.getState()
      const at = live.current.element()?.contains(event.target as Node) ? live.current.pointAt(event) : null
      if (at && state.placementMode) state.addObjectAt(state.placementMode, at.x, at.z)
      else state.setPlacementMode(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [mode])

  return mode && point ? { mode, point } : null
}
