/**
 * Every number field in the app changes by dragging sideways, like the size
 * fields in drawing tools: drag right for more, left for less, Shift for ten
 * times faster, Alt for ten times finer. A plain click selects the number to
 * type over. The value lands once, on release, so a drag is one undo step.
 */
const START_PX = 4
/** Pixels of drag per step of the field. */
const PX_PER_STEP = 5

const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

export function scrubbed(input: Pick<HTMLInputElement, 'min' | 'max' | 'step'>, start: number, dx: number, speed = 1): number {
  const step = Number(input.step) || 1
  const value = start + Math.round((dx / PX_PER_STEP) * speed) * step
  const min = input.min === '' ? -Infinity : Number(input.min)
  const max = input.max === '' ? Infinity : Number(input.max)
  return Number(Math.min(max, Math.max(min, value)).toFixed(4))
}

export function installNumberScrub(doc: Document = document) {
  doc.addEventListener('pointerdown', (event) => {
    const input = event.target as HTMLInputElement
    if (event.button !== 0 || !(input instanceof HTMLInputElement) || input.type !== 'number') return
    // While it is being typed in, a drag selects text as usual.
    if (input.disabled || input.readOnly || doc.activeElement === input) return
    const before = input.value
    const start = Number(before || input.placeholder) || 0
    let scrubbing = false

    const move = (now: PointerEvent) => {
      const dx = now.clientX - event.clientX
      if (!scrubbing && Math.abs(dx) < START_PX) return
      scrubbing = true
      doc.documentElement.style.cursor = 'ew-resize'
      // Shown only: React hears about it once, on release.
      setValue.call(input, String(scrubbed(input, start, dx, now.shiftKey ? 10 : now.altKey ? 0.1 : 1)))
    }
    const end = (now: PointerEvent | KeyboardEvent) => {
      if (now instanceof KeyboardEvent && now.key !== 'Escape') return
      doc.removeEventListener('pointermove', move, true)
      doc.removeEventListener('pointerup', end, true)
      doc.removeEventListener('pointercancel', end, true)
      doc.removeEventListener('keydown', end, true)
      doc.documentElement.style.cursor = ''
      if (now.type !== 'pointerup') {
        setValue.call(input, before)
        now.stopPropagation()
      } else if (!scrubbing) {
        input.focus()
        input.select()
      } else if (input.value !== before) {
        // Fields commit on input or on blur: give them both.
        input.focus()
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.blur()
      }
    }
    doc.addEventListener('pointermove', move, true)
    doc.addEventListener('pointerup', end, true)
    doc.addEventListener('pointercancel', end, true)
    doc.addEventListener('keydown', end, true)
  }, true)
  // The press would focus the field and start selecting its text.
  doc.addEventListener('mousedown', (event) => {
    const input = event.target as HTMLInputElement
    if (event.button === 0 && input instanceof HTMLInputElement && input.type === 'number' && doc.activeElement !== input) event.preventDefault()
  }, true)
}
