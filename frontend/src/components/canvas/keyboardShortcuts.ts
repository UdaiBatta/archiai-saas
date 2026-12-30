import { isEditableTarget } from '../../utils/editableTarget'

export type CanvasShortcut =
  | 'copy'
  | 'paste'
  | 'undo'
  | 'redo'
  | 'duplicate'
  | 'delete'
  | 'escape'

export function getCanvasShortcut(event: KeyboardEvent): CanvasShortcut | null {
  if (isEditableTarget(event.target)) return null

  const key = event.key.toLowerCase()
  const command = event.ctrlKey || event.metaKey

  if (command && key === 'c') return 'copy'
  if (command && key === 'v') return 'paste'
  if (command && key === 'z' && event.shiftKey) return 'redo'
  if (command && key === 'z') return 'undo'
  if (event.ctrlKey && key === 'y') return 'redo'
  if (command && key === 'd') return 'duplicate'
  if (event.key === 'Delete' || event.key === 'Backspace') return 'delete'
  if (event.key === 'Escape') return 'escape'

  return null
}

const ARROWS: Record<string, { axis: 'x' | 'z'; way: 1 | -1 }> = {
  ArrowLeft: { axis: 'x', way: -1 },
  ArrowRight: { axis: 'x', way: 1 },
  ArrowUp: { axis: 'z', way: -1 },
  ArrowDown: { axis: 'z', way: 1 },
}

/** Arrow keys move the selection, unless a control that uses them has the focus. */
export function getNudge(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) return null
  if ((event.target as Element | null)?.closest?.('[role=toolbar],[role=radiogroup],[role=menu],[role=menubar],[role=dialog],[role=listbox],[role=tablist]')) return null
  return ARROWS[event.key] ?? null
}
