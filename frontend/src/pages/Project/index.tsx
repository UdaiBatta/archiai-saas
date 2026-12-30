import { useState, useEffect, useRef } from 'react'
import axios from 'axios'
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import projectService, { Project } from '../../services/project.service'
import { PageMessage } from '../../components/ui/PageMessage'
import { PlanCanvas, preloadCanvas3D } from '../../components/canvas/PlanCanvas'
import { ZoningView } from '../../components/canvas/ZoningView'
import { RoomGraphView } from '../../components/canvas/RoomGraphView'
import { RightPanel } from '../../components/canvas/RightPanel'
import { EditorTopBar } from '../../components/canvas/EditorTopBar'
import { EditorDock } from '../../components/canvas/EditorDock'
import { BottomStatusBar } from '../../components/canvas/BottomStatusBar'
import { MeasurePanel } from '../../components/canvas/MeasurePanel'
import { SelectionGizmo } from '../../components/canvas/SelectionGizmo'
import { WorkspacePanel } from '../../components/canvas/WorkspacePanel'
import { CommandBar } from '../../components/canvas/CommandBar'
import { BriefReviewPanel } from '../../components/canvas/BriefReviewPanel'
import {
  DesignDraftResponse,
  fetchDesignDraft,
  getLatestProjectDesign,
  LayoutOption,
  revisionConflictOf,
  saveDesignLayout,
} from '../../services/design.service'
import { extractBrief, generateMvpLayout } from '../../services/mvp.service'
import { generateResponseToCanvas } from '../../services/mvpLayoutAdapter'
import {
  reviewWithOverrides,
  withDrawnPlot,
  type GenerationOverrides,
} from '../../services/mvpGenerationPolicy'
import { useCanvasStore, type CanvasViewMode } from '../../store/canvasStore'
import { loadPreferences, usesLightDrawing } from '../../utils/preferences'
import { layoutPngDataUrl, layoutThumbnailDataUrl } from '../../components/canvas/LayoutThumbnail'
import { VersionHistoryDrawer } from '../../components/canvas/VersionHistoryDrawer'
import { ActivityDrawer } from '../../components/canvas/ActivityDrawer'
import { useAutoSave } from '../../hooks/useAutoSave'
import { useMvpQualityValidation } from '../../hooks/useMvpQualityValidation'
import { getApiErrorMessage } from '../../services/apiError'
import { ShareProjectDialog } from '../../components/projects/ShareProjectDialog'
import { LayoutOptionsDialog } from '../../components/canvas/LayoutOptionsDialog'
import { SaveConflictBanner } from '../../components/canvas/SaveConflictBanner'
import { DEFAULT_LAYOUT_PRESET } from '../../components/canvas/modelView'
import type { CanvasLayout } from '../../store/canvasStore'
import type { ExtractResponse, RequirementsSpec } from '../../types/contracts'

// The card preview is drawn from the plan data. A screenshot of the first
// <canvas> came out black whenever the 2D (SVG) view was the one on screen.
function captureCanvasThumbnail() {
  const { rooms, floors } = useCanvasStore.getState()
  return layoutThumbnailDataUrl(rooms, floors)
}

/** The plan as a PNG, for the PNG and PDF exports. */
function capturePlanPng() {
  const { rooms, floors } = useCanvasStore.getState()
  return layoutPngDataUrl(rooms, floors)
}

function exportFileName(projectTitle: string, extension: string) {
  const safeTitle = projectTitle
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'archiai-project'
  return `${safeTitle}-${new Date().toISOString().slice(0, 10)}.${extension}`
}

function downloadDataUrl(dataUrl: string, fileName: string) {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
}

async function downloadProjectPdf(
  project: Project,
  layout: CanvasLayout,
  canvasImage: string,
  recordExport: () => Promise<unknown>,
) {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const margin = 15
  const contentWidth = 180
  let y = 20

  pdf.setFontSize(18)
  pdf.text(project.title, margin, y)
  y += 9
  pdf.setFontSize(9)
  pdf.setTextColor(90)
  pdf.text(`Exported ${new Date().toLocaleString()}`, margin, y)
  y += 8

  if (project.description) {
    pdf.setFontSize(11)
    pdf.setTextColor(35)
    const description = pdf.splitTextToSize(project.description, contentWidth)
    pdf.text(description, margin, y)
    y += description.length * 5 + 5
  }

  const prompt = typeof layout.metadata?.prompt === 'string' ? layout.metadata.prompt : null
  if (prompt) {
    pdf.setFontSize(10)
    pdf.setTextColor(35)
    pdf.text('Design brief', margin, y)
    y += 5
    pdf.setFontSize(9)
    const promptLines = pdf.splitTextToSize(prompt, contentWidth)
    pdf.text(promptLines, margin, y)
    y += promptLines.length * 4.5 + 6
  }

  const imageProperties = pdf.getImageProperties(canvasImage)
  const imageHeight = Math.min(112, contentWidth * (imageProperties.height / imageProperties.width))
  pdf.addImage(canvasImage, 'PNG', margin, y, contentWidth, imageHeight)
  y += imageHeight + 8

  if (y > 250) {
    pdf.addPage()
    y = 20
  }

  const metadata = layout.metadata ?? {}
  const details = [
    typeof metadata.buildingType === 'string' ? `Building type: ${metadata.buildingType}` : null,
    typeof metadata.totalFloors === 'number' ? `Floors: ${metadata.totalFloors}` : null,
    typeof metadata.totalRooms === 'number' ? `Rooms: ${metadata.totalRooms}` : `Rooms: ${layout.rooms.length}`,
    typeof metadata.totalAreaSqm === 'number' ? `Area: ${metadata.totalAreaSqm} sqm` : null,
    layout.insights ? `Layout quality score: ${layout.insights.score}/100` : null,
  ].filter((value): value is string => Boolean(value))

  pdf.setFontSize(10)
  pdf.setTextColor(35)
  pdf.text('Layout summary', margin, y)
  y += 5
  pdf.setFontSize(9)
  details.forEach((detail) => {
    pdf.text(detail, margin, y)
    y += 4.5
  })

  await recordExport()
  pdf.save(exportFileName(project.title, 'pdf'))
}

function layoutSnapshotKey(layout: Pick<DesignDraftResponse, 'version' | 'metadata' | 'building' | 'floors' | 'rooms'>) {
  return JSON.stringify({
    version: layout.version,
    metadata: layout.metadata,
    building: layout.building,
    floors: layout.floors,
    rooms: layout.rooms,
  })
}

function hasRecoverableDraft(
  savedLayout: Pick<DesignDraftResponse, 'version' | 'metadata' | 'building' | 'floors' | 'rooms'>,
  draftLayout: Pick<DesignDraftResponse, 'version' | 'metadata' | 'building' | 'floors' | 'rooms'>,
) {
  return layoutSnapshotKey(savedLayout) !== layoutSnapshotKey(draftLayout)
}

// URL <-> store mapping for the editor view switcher, so 2D/3D/Zoning/Graph
// are deep-linkable (?view=2d|3d|zoning|graph) and survive reload/back.
const VIEW_PARAM_TO_MODE: Record<string, CanvasViewMode> = {
  '2d': 'floor_plan',
  '3d': '3d',
  zoning: 'zoning',
  graph: 'graph',
}
const VIEW_MODE_TO_PARAM: Record<CanvasViewMode, string> = {
  floor_plan: '2d',
  '3d': '3d',
  zoning: 'zoning',
  graph: 'graph',
}

function clarificationFromError(
  error: unknown,
): Pick<ExtractResponse, 'route' | 'questions' | 'optional_missing'> | null {
  const payload = (
    error as {
      response?: {
        data?: {
          error?: {
            route?: unknown
            questions?: unknown
            optional_missing?: unknown
          }
        }
      }
    }
  ).response?.data?.error
  if (
    payload &&
    (payload.route === 'vague' || payload.route === 'conflict') &&
    Array.isArray(payload.questions)
  ) {
    return {
      route: payload.route,
      questions: payload.questions.filter(
        (question): question is string => typeof question === 'string',
      ),
      optional_missing: Array.isArray(payload.optional_missing)
        ? payload.optional_missing.filter(
            (question): question is string => typeof question === 'string',
          )
        : [],
    }
  }
  return null
}

/** Scores manual edits in the background. Its own component: the hook reads
 * every room, and at page level it re-rendered the whole editor on each drag step. */
function QualityValidation() {
  useMvpQualityValidation()
  return null
}

/** One editor per project: switching projects starts clean instead of carrying state over. */
export default function ProjectPage() {
  const { id } = useParams<{ id: string }>()
  return <ProjectEditor key={id} />
}

function ProjectEditor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, logOut } = useAuth()

  // Settings > Preferences: the grid-snapping default, applied per project opened.
  useEffect(() => {
    useCanvasStore.getState().setSnapToGrid(loadPreferences(user?.id).snapToGrid)
  }, [id, user?.id])

  const [project, setProject] = useState<Project | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const [editing, setEditing] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const [prompt, setPrompt] = useState('')
  const [showParams, setShowParams] = useState(false)
  const [plotWidthM, setPlotWidthM] = useState('')
  const [floorsOverride, setFloorsOverride] = useState('')
  const [orientation, setOrientation] = useState<'' | 'N' | 'S' | 'E' | 'W'>('')
  const [alternatives, setAlternatives] = useState<LayoutOption[]>([])
  const [activeOption, setActiveOption] = useState(0)
  const [reviewChanges, setReviewChanges] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const modelStage = searchParams.get('stage') === 'model'
  const [generating, setGenerating] = useState(false)
  const [generationStage, setGenerationStage] = useState<
    'idle' | 'extracting' | 'generating'
  >('idle')
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [briefReview, setBriefReview] = useState<ExtractResponse | null>(null)
  // Brief step over an existing plan (Edit ▸ Edit brief). Without a plan the
  // brief step is simply what the page shows.
  const [editingBrief, setEditingBrief] = useState(false)
  const [reviewPrompt, setReviewPrompt] = useState('')
  const [generationNotice, setGenerationNotice] = useState<string | null>(null)
  const [layoutSaving, setLayoutSaving] = useState(false)
  const [layoutSaveError, setLayoutSaveError] = useState<string | null>(null)
  const [versionName, setVersionName] = useState('')
  const [changeSummary, setChangeSummary] = useState('')
  const [duplicating, setDuplicating] = useState(false)
  const [duplicateError, setDuplicateError] = useState<string | null>(null)
  const generateAbortRef = useRef<AbortController | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [exportingImage, setExportingImage] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const designId = useCanvasStore((s) => s.designId)
  const roomCount = useCanvasStore((s) => s.rooms.length)
  // A project started blank (New project ▸ plot only) has its plot but no
  // rooms yet: it opens the editor, not the brief step.
  const plotFootprint = useCanvasStore((s) => (s.layoutMetadata.pipeline === 'mvp' ? s.floors[0]?.footprint : undefined))
  const plotFacing = useCanvasStore((s) => (s.layoutMetadata.mvpRequirements as RequirementsSpec | undefined)?.facing)
  const hasPlan = roomCount > 0 || plotFootprint !== undefined
  const selectedId = useCanvasStore((s) => s.selectedId)
  const activityCount = useCanvasStore((s) => s.activityLog.length)
  const viewMode = useCanvasStore((s) => s.viewMode)
  // Persp/Axo picked in the lens dock: the 3D view opens with that camera.
  const [lensExitPreset, setLensExitPreset] = useState<'perspective' | 'axo'>(DEFAULT_LAYOUT_PRESET)
  const loadLayout = useCanvasStore((s) => s.loadLayout)
  const clearLayout = useCanvasStore((s) => s.clearLayout)
  const serializeLayout = useCanvasStore((s) => s.serializeLayout)
  const setRecoveredDraftAvailable = useCanvasStore((s) => s.setRecoveredDraftAvailable)

  // Paused while a named save runs: two saves on one revision would refuse each other.
  const autosaveSettled = useAutoSave({ designId, enabled: Boolean(designId) && !layoutSaving })

  useEffect(
    () => () => {
      generateAbortRef.current?.abort()
    },
    [],
  )

  // Refreshes the project-card thumbnail right after Generate, not
  // just on manual Save Layout — Generate already persists a Design behind
  // the scenes, so a project can otherwise sit with no real preview
  // indefinitely if the user never clicks Save. Fire-and-forget: a
  // best-effort upload that never blocks or fails the generation flow.
  const refreshThumbnailAfterGenerate = () => {
    if (!id) return
    void (async () => {
      const thumbnailUrl = captureCanvasThumbnail()
      if (!thumbnailUrl) return
      try {
        await projectService.update(id, { thumbnail_url: thumbnailUrl })
        setProject((current) => (current ? { ...current, thumbnail_url: thumbnailUrl } : current))
      } catch (err) {
        console.warn('Failed to refresh project thumbnail', err)
      }
    })()
  }

  const currentGenerationOverrides = (): GenerationOverrides => ({
    plotWidthM,
    floors: floorsOverride,
    orientation,
  })

  const requestBriefReview = async (sourcePrompt: string) => {
    const controller = new AbortController()
    generateAbortRef.current = controller
    setGenerating(true)
    setGenerationStage('extracting')
    setGenerateError(null)
    setLayoutSaveError(null)
    try {
      const result = await extractBrief(sourcePrompt, controller.signal)
      if (controller.signal.aborted) return
      setBriefReview(reviewWithOverrides(withDrawnPlot(result, plotFootprint, plotFacing), currentGenerationOverrides()))
      setReviewPrompt(sourcePrompt)
    } catch (err) {
      // A user cancel is not an error — the brief review just never opens.
      if (!axios.isCancel(err)) {
        setGenerateError(
          getApiErrorMessage(
            err,
            'Could not read that description. Please try again.',
          ),
        )
      }
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null
        setGenerating(false)
        setGenerationStage('idle')
      }
    }
  }

  const handleSubmit = async () => {
    const sourcePrompt = prompt.trim()
    if (!sourcePrompt) return
    await requestBriefReview(sourcePrompt)
  }

  const handleGenerateReviewed = async (useDefaults: boolean, extraNotes?: string) => {
    if (!briefReview) return
    // Extra rooms/constraints re-run extraction so the reviewed requirements
    // genuinely pick them up, then the (updated) review is shown again.
    if (extraNotes?.trim()) {
      const merged =
        (reviewPrompt || prompt.trim()) + '\n\nAdditional requirements: ' + extraNotes.trim()
      setPrompt(merged)
      setBriefReview(null)
      await requestBriefReview(merged)
      return
    }
    const activeReview = briefReview
    const sourcePrompt = reviewPrompt || prompt.trim()
    const controller = new AbortController()
    generateAbortRef.current = controller
    setGenerating(true)
    setGenerationStage('generating')
    setGenerateError(null)
    setLayoutSaveError(null)
    try {
      const result = await generateMvpLayout({
        requirements: activeReview.requirements,
        useDefaults,
        projectId: id,
        prompt: sourcePrompt,
      }, controller.signal)
      if (controller.signal.aborted) return
      const initialLayout = generateResponseToCanvas(result, sourcePrompt)
      loadLayout(initialLayout)
      setAlternatives([initialLayout as LayoutOption, ...((result.alternatives ?? []) as LayoutOption[])])
      setGenerationNotice(
        result.defaults_applied.length > 0
          ? `Assumed: ${result.defaults_applied.join(', ')}`
          : null,
      )
      setActiveOption(0)
      setReviewChanges(false)
      useCanvasStore.getState().setViewMode('floor_plan')
      setSearchParams((current) => { const next = new URLSearchParams(current); next.delete('stage'); next.set('view', '2d'); return next }, { replace: true })
      refreshThumbnailAfterGenerate()
      setRecoveredDraftAvailable(false)
      setBriefReview(null)
      setReviewPrompt('')
      setPrompt('')
      setEditingBrief(false)
    } catch (err) {
      if (axios.isCancel(err) || controller.signal.aborted) return
      const clarification = clarificationFromError(err)
      if (clarification) {
        setBriefReview({
          ...activeReview,
          ...clarification,
        })
      } else {
        setGenerateError(
          getApiErrorMessage(
            err,
            'Generation failed. Try a more detailed description.',
          ),
        )
      }
    } finally {
      if (generateAbortRef.current === controller) {
        generateAbortRef.current = null
        setGenerating(false)
        setGenerationStage('idle')
      }
    }
  }

  const handleClarifyBrief = async (answers: string[], extraNotes?: string) => {
    if (!briefReview) return
    const additions = briefReview.questions.map(
      (question, index) => `${question}\nAnswer: ${answers[index]}`,
    )
    if (extraNotes?.trim()) additions.push('Additional requirements: ' + extraNotes.trim())
    const clarifiedPrompt =
      `${reviewPrompt || prompt.trim()}\n\nAdditional details:\n${additions.join('\n')}`
    setPrompt(clarifiedPrompt)
    setBriefReview(null)
    await requestBriefReview(clarifiedPrompt)
  }

  const handlePromptChange = (value: string) => {
    setPrompt(value)
    setGenerationNotice(null)
    setBriefReview(null)
  }

  const cancelGeneration = () => {
    generateAbortRef.current?.abort()
  }

  const handlePickOption = (option: LayoutOption) => {
    const { designId: currentDesignId, designVersionId: currentDesignVersionId, viewMode: currentView, hasUnsavedChanges } = useCanvasStore.getState()
    if (hasUnsavedChanges && !window.confirm('Switch options and replace your unsaved layout edits? Save first if you want to keep them.')) return
    loadLayout({
      ...option,
      designId: currentDesignId ?? undefined,
      designVersionId: currentDesignVersionId ?? undefined,
    })
    useCanvasStore.getState().markDirty()
    useCanvasStore.getState().setViewMode(currentView)
    setActiveOption(alternatives.indexOf(option))
  }

  const enterModelStage = () => {
    useCanvasStore.getState().resetInteraction()
    useCanvasStore.getState().setPlacementMode(null)
    useCanvasStore.getState().setViewMode('3d')
    setReviewChanges(false)
    setSearchParams((current) => { const next = new URLSearchParams(current); next.set('stage', 'model'); next.set('view', '3d'); return next }, { replace: true })
  }

  const leaveModelStage = () => {
    useCanvasStore.getState().setPlacementMode(null)
    useCanvasStore.getState().setViewMode('floor_plan')
    setSearchParams((current) => { const next = new URLSearchParams(current); next.delete('stage'); next.set('view', '2d'); return next }, { replace: true })
  }

  const openReview = (value: boolean) => {
    setReviewChanges(value)
    setPanelOpen(true)
  }

  const handleSaveLayout = async () => {
    if (!designId) {
      setLayoutSaveError('Generate or load a design before saving layout.')
      useCanvasStore.setState({ saveStatus: 'error' })
      return
    }
    setLayoutSaving(true)
    setLayoutSaveError(null)
    useCanvasStore.setState({ saveStatus: 'saving' })
    const thumbnailUrl = captureCanvasThumbnail()
    try {
      await autosaveSettled()
      const layout = serializeLayout()
      const sent = JSON.stringify(layout)
      const result = await saveDesignLayout(designId, layout, {
        versionName: versionName.trim() || undefined,
        changeSummary: changeSummary.trim() || undefined,
        thumbnailUrl,
        baseRevision: useCanvasStore.getState().designRevision,
      })
      useCanvasStore.getState().markLayoutSaved(result, JSON.stringify(serializeLayout()) !== sent)
      setRecoveredDraftAvailable(false)
      setVersionName('')
      setChangeSummary('')
      if (thumbnailUrl) {
        setProject((current) =>
          current
            ? { ...current, thumbnail_url: thumbnailUrl, updated_at: new Date().toISOString() }
            : current
        )
      }
    } catch (err) {
      const conflict = revisionConflictOf(err)
      if (conflict) {
        // Changed elsewhere: keep these edits and let the banner offer the choices.
        useCanvasStore.getState().markSaveConflict(conflict)
        useCanvasStore.setState({ saveStatus: 'unsaved' })
      } else {
        useCanvasStore.setState({ saveStatus: 'error' })
        setLayoutSaveError(getApiErrorMessage(err, 'Failed to save layout'))
      }
    } finally {
      setLayoutSaving(false)
    }
  }

  useEffect(() => {
    if (!id) return
    let active = true

    // Never show, or autosave, the project that was open before this one.
    clearLayout()
    setLoading(true)
    setError(null)

    async function loadProject(projectId: string) {
      try {
        const [data, latestDesign] = await Promise.all([
          projectService.get(projectId),
          getLatestProjectDesign(projectId).catch((err) => {
            if ((err as { response?: { status?: number } }).response?.status === 404) return null // no plan yet
            throw err
          }),
        ])
        // A draft that cannot be read stops the load too: opening the older
        // saved copy instead would let autosave write over the newer work.
        const draft = latestDesign?.designId ? await fetchDesignDraft(latestDesign.designId) : null
        if (!active) return
        setProject(data)
        if (latestDesign) {
          loadLayout(latestDesign)
          // Autosave is the user's latest work: open on it, no "recover?"
          // prompt. The status shows it as auto-saved, not a named save.
          if (draft && hasRecoverableDraft(latestDesign, draft)) {
            loadLayout(draft)
            useCanvasStore.setState({
              saveStatus: 'unsaved',
              hasUnsavedChanges: false,
              draftStatus: 'saved',
              lastDraftSavedAt: draft.updatedAt ?? draft.createdAt,
              latestDraftVersionId: draft.id,
            })
          }
          // The draft was read after the saved copy, so its revision is the newer one.
          if (draft?.revision != null) useCanvasStore.getState().setDesignRevision(draft.revision)
        }
        setLoading(false)
      } catch (err) {
        if (!active) return
        if ((err as { response?: { status?: number } }).response?.status === 404) {
          navigate('/projects')
        } else {
          setError(getApiErrorMessage(err, 'This project could not be opened. Check your connection and try again.'))
          setLoading(false)
        }
      }
    }

    void loadProject(id)

    return () => {
      active = false
    }
  }, [id, navigate, loadLayout, clearLayout, loadAttempt])

  // Nothing drawn yet: fetch the 3D view while the brief is being written.
  useEffect(() => {
    if (!loading && !hasPlan && !usesLightDrawing(user?.id)) preloadCanvas3D()
  }, [loading, hasPlan, user?.id])

  // Adopt ?view= from the URL (initial load, back/forward navigation).
  useEffect(() => {
    const view = searchParams.get('view')
    const mode = searchParams.get('stage') === 'model' ? '3d'
      // No view asked for: a light computer opens on the plan drawing.
      : view === null && usesLightDrawing(user?.id) ? 'floor_plan'
      : VIEW_PARAM_TO_MODE[view ?? '']
    if (mode && mode !== useCanvasStore.getState().viewMode) {
      useCanvasStore.getState().setViewMode(mode)
    }
  }, [searchParams, user?.id])

  // Reflect the live view into the URL. Reads the store directly so the
  // adoption effect above (same commit) can't be overwritten by a stale
  // closure value.
  useEffect(() => {
    const liveMode = useCanvasStore.getState().viewMode
    const param = VIEW_MODE_TO_PARAM[liveMode]
    setSearchParams(
      (current) => {
        if (current.get('view') === param) return current
        const next = new URLSearchParams(current)
        next.set('view', param)
        return next
      },
      { replace: true },
    )
  }, [viewMode, setSearchParams])

  // Arriving from /projects/new: the brief was just written there, so read
  // it back for review at once (review, not generate: nothing is drawn
  // until the user confirms what was understood).
  useEffect(() => {
    const state = location.state as { initialPrompt?: string; review?: boolean } | null
    if (!state?.initialPrompt) return
    setPrompt(state.initialPrompt)
    navigate(location.pathname, { replace: true, state: null })
    if (state.review) void requestBriefReview(state.initialPrompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per arrival
  }, [location.pathname, location.state, navigate])

  const enterEditMode = () => {
    if (!project) return
    setEditTitle(project.title)
    setEditDescription(project.description ?? '')
    setSaveError(null)
    setEditing(true)
  }

  const cancelEdit = () => {
    setEditing(false)
    setSaveError(null)
  }

  const handleSave = async () => {
    if (!id || !project) return
    setSaving(true)
    setSaveError(null)
    try {
      const updated = await projectService.update(id, {
        title: editTitle,
        description: editDescription,
      })
      setProject(updated)
      setEditing(false)
    } catch (err) {
      const apiErr = err as { response?: { data?: { error?: string } } }
      setSaveError(apiErr.response?.data?.error ?? 'Failed to save project')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!id) return
    if (!window.confirm('Delete this project?')) return
    setDeleting(true)
    try {
      await projectService.delete(id)
      navigate('/projects')
    } catch (err) {
      const apiErr = err as { response?: { data?: { error?: string } } }
      setDeleteError(apiErr.response?.data?.error ?? 'Failed to delete project')
      setDeleting(false)
    }
  }

  const handleDuplicate = async () => {
    if (!id) return
    setDuplicating(true)
    setDuplicateError(null)
    try {
      const duplicate = await projectService.duplicate(id)
      navigate(`/projects/${duplicate.id}`)
    } catch (err) {
      const apiErr = err as { response?: { data?: { error?: string } } }
      setDuplicateError(apiErr.response?.data?.error ?? 'Failed to duplicate project')
      setDuplicating(false)
    }
  }

  const handleExportImage = async () => {
    if (!id || !project) return
    setExportingImage(true)
    setExportError(null)
    try {
      const image = await capturePlanPng()
      if (!image) {
        setExportError('The canvas is not ready for export yet.')
        return
      }
      await projectService.recordExport(id, 'image')
      downloadDataUrl(image, exportFileName(project.title, 'png'))
    } catch (err) {
      setExportError(getApiErrorMessage(err, 'Failed to export PNG'))
    } finally {
      setExportingImage(false)
    }
  }

  const handleExportPdf = async () => {
    if (!id || !project) return
    setExportingPdf(true)
    setExportError(null)
    try {
      const image = await capturePlanPng()
      if (!image) {
        setExportError('The canvas is not ready for export yet.')
        return
      }
      await downloadProjectPdf(
        project,
        serializeLayout(),
        image,
        () => projectService.recordExport(id, 'pdf'),
      )
    } catch (err) {
      setExportError(getApiErrorMessage(err, 'Failed to export PDF'))
    } finally {
      setExportingPdf(false)
    }
  }

  const editBrief = () => {
    // Start from the brief this plan was made from.
    const saved = useCanvasStore.getState().layoutMetadata.prompt
    if (!prompt.trim() && typeof saved === 'string') setPrompt(saved)
    setGenerateError(null)
    setEditingBrief(true)
  }

  if (loading) return <PageMessage>Opening the project…</PageMessage>

  if (error) {
    return (
      <PageMessage alert>
        <p className="text-ink">{error}</p>
        <div className="mt-4 flex justify-center gap-2">
          <button type="button" onClick={() => setLoadAttempt((n) => n + 1)} className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-graphite-950 hover:bg-accent-bright">Try again</button>
          <button type="button" onClick={() => navigate('/projects')} className="rounded-lg border border-ink/15 px-4 py-2 text-xs text-ink hover:border-ink/30">All projects</button>
        </div>
      </PageMessage>
    )
  }

  if (!project) return null

  return (
    <div className="flex h-screen bg-surface">
      <QualityValidation />
      {/* Main — editor pages use the compact tool rail only (no dashboard sidebar) */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Canvas + Inspector row */}
        <div className="flex-1 flex overflow-hidden">
          <div className="relative h-full min-w-0 flex-1">
            {!hasPlan ? <div className="drawing-grid h-full" /> :
            viewMode === '3d' || viewMode === 'floor_plan' ? (
              <PlanCanvas className="h-full" readOnly={generating} modelStage={modelStage} initialPreset={lensExitPreset} dock={!editingBrief} />
            ) : (
              <>
                {viewMode === 'zoning' && <ZoningView className="h-full" />}
                {viewMode === 'graph' && <RoomGraphView className="h-full" />}
                {!editingBrief && <EditorDock
                  className="bottom-12"
                  preset={null}
                  readOnly={generating}
                  modelStage={modelStage}
                  onPreset={(preset) => {
                    if (preset !== 'top') setLensExitPreset(preset)
                    useCanvasStore.getState().setViewMode(preset === 'top' ? 'floor_plan' : '3d')
                  }}
                />}
              </>
            )}

            <EditorTopBar
              projectTitle={project.title}
              onBackToDashboard={() => navigate('/projects')}
              editing={editing}
              editTitle={editTitle}
              setEditTitle={setEditTitle}
              editDescription={editDescription}
              setEditDescription={setEditDescription}
              saveError={saveError}
              savingTitle={saving}
              onEnterEdit={enterEditMode}
              onCancelEdit={cancelEdit}
              onSaveTitle={handleSave}
              onShare={() => setShareOpen(true)}
              avatarName={user?.name ?? user?.email ?? ''}
              avatarEmail={user?.email}
              onSignOut={logOut}
              designId={designId}
              hasLayout={hasPlan}
              layoutSaving={layoutSaving}
              layoutSaveError={layoutSaveError}
              versionName={versionName}
              setVersionName={setVersionName}
              changeSummary={changeSummary}
              setChangeSummary={setChangeSummary}
              onSaveLayout={handleSaveLayout}
              menubar={{
                projectId: project.id,
                roomCount,
                onNewProject: () => navigate('/projects/new'),
                onOpenProject: (projectId) => navigate(`/projects/${projectId}`),
                onAllProjects: () => navigate('/projects'),
                onDuplicate: handleDuplicate,
                onExportImage: handleExportImage,
                onExportPdf: handleExportPdf,
                onExportError: setExportError,
                onShare: () => setShareOpen(true),
                onProjectDetails: enterEditMode,
                onDelete: handleDelete,
                onHistory: () => setHistoryOpen(true),
                onActivity: () => setActivityOpen(true),
                onEditBrief: editBrief,
                onOptions: () => setOptionsOpen(true),
                optionCount: modelStage ? 0 : alternatives.length,
                activeOption,
                onPickOption: (index) => handlePickOption(alternatives[index]),
                exportingImage,
                exportingPdf,
                duplicating,
                deleting,
              }}
              exportError={exportError}
              duplicateError={duplicateError}
              deleteError={deleteError}
            />

            {briefReview && (
              <BriefReviewPanel
                key={`${reviewPrompt}:${briefReview.route}:${briefReview.questions.join('|')}`}
                review={briefReview}
                busy={generating}
                error={generateError}
                onGenerate={handleGenerateReviewed}
                onClarify={handleClarifyBrief}
                onCancel={() => {
                  setBriefReview(null)
                  setGenerateError(null)
                }}
                onStop={cancelGeneration}
              />
            )}

            {hasPlan && !editingBrief && <>
              <div className="absolute inset-x-3 top-16 z-30 flex flex-wrap items-center justify-between gap-2">
                {modelStage ? <div className="flex items-center gap-3"><button type="button" onClick={leaveModelStage} disabled={generating} className="rounded-lg border border-ink/15 bg-graphite-800/95 px-3 py-2 text-xs text-ink">← Back to layout</button><span className="text-xs font-semibold text-ink">3D model</span></div> : null}
                <div className="ml-auto flex items-center gap-2">
                  <button type="button" aria-expanded={panelOpen} onClick={() => setPanelOpen(!panelOpen)} className="rounded-lg border border-ink/15 bg-graphite-800 px-3 py-2 text-xs text-ink lg:hidden">Rooms & details</button>
                </div>
              </div>
              {!generating && (viewMode === 'floor_plan' || viewMode === '3d') && <MeasurePanel />}
              {!generating && (viewMode === 'floor_plan' || viewMode === '3d') && <SelectionGizmo />}
            </>}

            {activityCount > 0 && !selectedId && !generationNotice && !activityOpen && (
              <button
                type="button"
                onClick={() => openReview(true)}
                className="absolute left-1/2 top-28 z-20 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-full border border-ink/15 bg-graphite-800/95 px-4 py-2 text-xs font-medium text-muted shadow-sm backdrop-blur hover:border-accent/60 hover:text-ink"
              >
                <span className="font-mono tabular-nums text-accent-bright">{activityCount}</span>
                {activityCount === 1 ? 'change made this session' : 'changes made this session'}
                <span className="font-semibold text-ink">— Review</span>
              </button>
            )}

            {generationNotice && (
              <div
                role="status"
                aria-live="polite"
                className="absolute left-1/2 top-28 z-20 flex w-max max-w-[90%] -translate-x-1/2 items-center gap-3 rounded-xl border border-warn/30 bg-graphite-800/95 px-4 py-2 shadow-sm backdrop-blur"
              >
                <span className="text-xs font-medium text-warn">{generationNotice}</span>
                <button
                  type="button"
                  aria-label="Dismiss assumptions"
                  className="text-xs font-medium text-warn hover:text-ink"
                  onClick={() => setGenerationNotice(null)}
                >
                  x
                </button>
              </div>
            )}

            {id && <SaveConflictBanner projectId={id} />}

            {editingBrief && hasPlan && (
              <div aria-hidden="true" className="absolute inset-0 z-10 bg-graphite-900/75 backdrop-blur-sm" />
            )}

            {(!hasPlan || editingBrief) && <CommandBar
              onBackToPlan={hasPlan ? () => setEditingBrief(false) : undefined}
              firstPlan={roomCount === 0}
              showParams={showParams}
              setShowParams={setShowParams}
              plotWidthM={plotWidthM}
              setPlotWidthM={setPlotWidthM}
              floorsOverride={floorsOverride}
              setFloorsOverride={setFloorsOverride}
              orientation={orientation}
              setOrientation={setOrientation}
              prompt={prompt}
              setPrompt={handlePromptChange}
              generating={generating}
              generationStage={generationStage}
              onCancel={cancelGeneration}
              busyLabel={
                generationStage === 'extracting'
                  ? 'Understanding...'
                  : generationStage === 'generating'
                    ? 'Generating...'
                    : undefined
              }
              generateError={generateError}
              onSubmit={handleSubmit}
            />}

            {hasPlan && roomCount === 0 && !editingBrief && plotFootprint && (
              <div role="status" className="pointer-events-none absolute left-3 top-40 z-20 w-60 rounded-xl motion-safe:animate-page-in border border-ink/10 bg-graphite-800/95 px-4 py-3 text-xs leading-relaxed text-muted shadow-lg backdrop-blur">
                <p className="text-sm font-semibold text-ink">Your {plotFootprint.w} × {plotFootprint.d} m plot is ready</p>
                <p className="mt-1">Choose <span className="text-ink">+ Add a room</span> in the panel, then click on the plot. Drag rooms against each other: walls, doors and windows build themselves where they meet.</p>
                <button type="button" onClick={editBrief} className="pointer-events-auto mt-2 text-left font-semibold text-accent-bright hover:underline">Or describe the home and get a first plan</button>
              </div>
            )}
            {hasPlan && <BottomStatusBar />}
          </div>
          {hasPlan && (viewMode === 'zoning' || viewMode === 'graph' ? <RightPanel onCreateModel={enterModelStage} open={panelOpen} onClose={() => setPanelOpen(false)} /> : <WorkspacePanel modelStage={modelStage} reviewChanges={reviewChanges} onReviewChanges={openReview} onCreateModel={enterModelStage} open={panelOpen} onClose={() => setPanelOpen(false)} busy={generating} />)}
        </div>
      </main>

      <VersionHistoryDrawer
        projectId={id!}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />

      <ActivityDrawer
        projectId={id!}
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
      />

      <ShareProjectDialog
        projectId={id!}
        projectTitle={project.title}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
      />

      <LayoutOptionsDialog open={optionsOpen} onClose={() => setOptionsOpen(false)} />
    </div>
  )
}
