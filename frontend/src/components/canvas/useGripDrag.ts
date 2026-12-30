import { useEffect, useRef, type RefObject } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { keepClick } from './HandleMark'

type CapturingTarget = Element & { setPointerCapture?: (id: number) => void; releasePointerCapture?: (id: number) => void }

/**
 * One drag of a grip in the 3D view: holds the camera still, follows the
 * captured pointer, and ends once, on release or on a cancel (Escape, a lost
 * window). `S` is whatever the drag needs to remember from its start.
 */
export function useGripDrag<S>(orbitRef: RefObject<{ enabled: boolean }>, on: { move: (state: S, event: ThreeEvent<PointerEvent>) => void; end: (state: S, cancelled: boolean) => void }) {
  const active = useRef<{ pointerId: number; state: S } | null>(null)
  const latest = useRef(on)
  latest.current = on

  const finish = (cancelled: boolean) => {
    const drag = active.current
    if (!drag) return
    active.current = null
    if (orbitRef.current) orbitRef.current.enabled = true
    latest.current.end(drag.state, cancelled)
  }
  useEffect(() => {
    const cancel = () => finish(true)
    window.addEventListener('archiai:cancel-canvas-interaction', cancel)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('archiai:cancel-canvas-interaction', cancel)
      window.removeEventListener('blur', cancel)
      cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finish only reads refs
  }, [])

  const release = (event: ThreeEvent<PointerEvent>) => {
    if (active.current?.pointerId !== event.pointerId) return
    event.stopPropagation()
    ;(event.target as CapturingTarget).releasePointerCapture?.(event.pointerId)
    finish(event.type === 'pointercancel')
  }
  return {
    begin: (event: ThreeEvent<PointerEvent>, state: S) => {
      event.stopPropagation()
      active.current = { pointerId: event.pointerId, state }
      if (orbitRef.current) orbitRef.current.enabled = false
      ;(event.target as CapturingTarget).setPointerCapture?.(event.pointerId)
    },
    handlers: {
      onClick: keepClick,
      onPointerMove: (event: ThreeEvent<PointerEvent>) => {
        const drag = active.current
        if (drag?.pointerId !== event.pointerId) return
        event.stopPropagation()
        latest.current.move(drag.state, event)
      },
      onPointerUp: release,
      onPointerCancel: release,
    },
  }
}
