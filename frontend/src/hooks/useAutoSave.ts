import { useCallback, useEffect, useRef } from 'react'

import { revisionConflictOf, saveDesignDraft } from '../services/design.service'
import { useCanvasStore } from '../store/canvasStore'

export const DEFAULT_AUTO_SAVE_DEBOUNCE_MS = 3000

interface UseAutoSaveOptions {
  designId?: string | null
  enabled?: boolean
  debounceMs?: number
}

function getErrorMessage(error: unknown) {
  if (
    typeof error === 'object' &&
    error !== null &&
    'response' in error
  ) {
    const response = (error as { response?: { data?: { error?: string; detail?: string } } }).response
    return response?.data?.error ?? response?.data?.detail ?? 'Failed to auto-save draft'
  }

  if (error instanceof Error) return error.message
  return 'Failed to auto-save draft'
}

export function useAutoSave({
  designId,
  enabled = true,
  debounceMs = DEFAULT_AUTO_SAVE_DEBOUNCE_MS,
}: UseAutoSaveOptions) {
  const hasUnsavedChanges = useCanvasStore((state) => state.hasUnsavedChanges)
  const draftStatus = useCanvasStore((state) => state.draftStatus)
  const serializeLayout = useCanvasStore((state) => state.serializeLayout)
  const markDraftSaving = useCanvasStore((state) => state.markDraftSaving)
  const markDraftSaved = useCanvasStore((state) => state.markDraftSaved)
  const markDraftError = useCanvasStore((state) => state.markDraftError)
  const markSaveConflict = useCanvasStore((state) => state.markSaveConflict)
  const saveConflict = useCanvasStore((state) => state.saveConflict)
  const markDirty = useCanvasStore((state) => state.markDirty)
  const mountedRef = useRef(true)
  /** The draft on its way to the server, resolving to the design's new revision. */
  const inFlightRef = useRef<Promise<number | undefined> | null>(null)
  const designIdRef = useRef(designId)
  designIdRef.current = designId

  // Leaving the editor sends the last few seconds of edits instead of dropping them.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const state = useCanvasStore.getState()
      const id = designIdRef.current
      if (!id || state.designId !== id || !state.hasUnsavedChanges || state.draftStatus === 'saving' || state.saveConflict) return
      const layout = state.serializeLayout()
      void (async () => {
        const baseRevision = (await inFlightRef.current) ?? state.designRevision
        await saveDesignDraft(id, layout, { baseRevision })
      })().catch((error) => console.warn('Could not save the last edits', error))
    }
  }, [])

  // Closing or reloading the tab cannot wait for a save, so the browser asks first.
  useEffect(() => {
    if (!designId || !hasUnsavedChanges || saveConflict) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [designId, hasUnsavedChanges, saveConflict])

  useEffect(() => {
    // While a save is refused (conflict) nothing is sent: the user chooses what
    // happens to the server's newer copy first.
    if (!enabled || !designId || !hasUnsavedChanges || draftStatus !== 'dirty' || saveConflict) {
      return
    }

    const timer = window.setTimeout(async () => {
      if (inFlightRef.current) return

      markDraftSaving()

      try {
        const payload = serializeLayout()
        const saved = JSON.stringify(payload)
        const request = saveDesignDraft(designId, payload, { baseRevision: useCanvasStore.getState().designRevision })
        inFlightRef.current = request.then((saved) => saved.revision, () => undefined)
        const draft = await request
        if (!mountedRef.current) return
        markDraftSaved(draft.updatedAt ?? draft.createdAt, draft.id, draft.revision)
        // Edits that landed while the request was in flight are not in this
        // draft, and markDraftSaved has just cleared the dirty flag they set.
        // Re-mark so the next debounce window drafts them instead of dropping
        // them and reporting "Saved" for work the server never received.
        if (JSON.stringify(serializeLayout()) !== saved) markDirty()
      } catch (error) {
        if (!mountedRef.current) return
        const conflict = revisionConflictOf(error)
        if (conflict) markSaveConflict(conflict)
        else markDraftError(getErrorMessage(error))
      } finally {
        inFlightRef.current = null
      }
    }, debounceMs)

    return () => {
      window.clearTimeout(timer)
    }
  }, [
    debounceMs,
    designId,
    draftStatus,
    enabled,
    hasUnsavedChanges,
    markDirty,
    markDraftError,
    markDraftSaved,
    markDraftSaving,
    markSaveConflict,
    saveConflict,
    serializeLayout,
  ])

  /** Resolves once no autosave is on its way to the server. */
  return useCallback(async () => void (await inFlightRef.current), [])
}
