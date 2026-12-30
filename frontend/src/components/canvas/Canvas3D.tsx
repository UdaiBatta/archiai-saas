import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei'
import { EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Scene } from './Scene'
import { RoomMesh as RoomMeshBase } from './RoomMesh'
import { MergedModel } from './MergedModel'
import { isMergeable } from './mergedGeometry'
import { TopPlanOverlay } from './TopPlanOverlay'
import { NeighbourHighlights } from './NeighbourHighlights'
import { PlacementGhost } from './PlacementGhost'
import { WallLineHighlight } from './WallLineHighlight'
import { TopPlanKeyboardLayer } from './TopPlanKeyboardLayer'
import { PauseWhileMoving, PerfReadout, SHOW_PERF } from './RenderBudget'
import { useCanvasStore } from '../../store/canvasStore'
import { canClearSelectionFromEmptyCanvas } from '../../store/interactionModel'
import { useCanvasKeyboardShortcuts } from './useCanvasKeyboardShortcuts'
import { shouldRenderCanvasObject } from './canvasObjectVisibility'
import { EDITOR_PALETTE } from './editorPalette'
import { hardViolationRoomIds, parseMvpQuality } from './qualityModel'
import { graphicsLevel } from '../../utils/graphics'
import * as THREE from 'three'
import { BLOCK_COLORS, DEFAULT_LAYOUT_PRESET, MODEL_COLORS, PERSPECTIVE_FOV, floorDisplay, type CameraPreset } from './modelView'
import { blocksActive, useViewStyle } from './viewStyleStore'
import { ExplodedRooms } from './ExplodedRooms'
import { useViewTransition } from './viewTransition'
import { LevelLines } from './LevelLines'
import { MoveGuides } from './MoveGuides'
import { MoveReadout } from './moveLines'
import { ViewCube } from './ViewCube'
import { useViewSide, ViewLink, type ViewLinkApi } from './ViewLink'
import { FACE_ANGLES, type CubeFace } from './viewDirection'
import { parseOrientation } from './orientationModel'
import { useSunAnalysis, useSunResultStale } from '../../analysis/sunAnalysis'
import { DOCK_CARD, EditorDock } from './EditorDock'
import { SavedViewsPanel, ViewCamera, type ViewCameraApi } from './SavedViewsPanel'
import { parseSavedViews, restorableFloor, type SavedView } from './savedViews'
import { MassLayer } from '../../site/MassLayer'
import { MassingPanel } from '../../site/MassingPanel'
import { AssistantPanel } from './AssistantPanel'
import { SiteLayer } from '../../site/SiteLayer'
import { SitePanel } from '../../site/SitePanel'
import { useSiteAndMasses } from '../../site/massStore'
import { zoningIssues } from '../../site/massing'
import { SunPanel } from '../../analysis/SunPanel'
import { AnalysisPanel } from '../../analysis/AnalysisPanel'
import { SunHoursLayer } from '../../analysis/SunHoursLayer'
import { useParams } from 'react-router-dom'
import { CommentLayer } from '../../collab/CommentLayer'
import { CommentsPanel } from '../../collab/CommentsPanel'
import { useComments } from '../../collab/commentsStore'
import { OptionsBar } from '../../site/OptionsBar'
import { ContextCredit, ContextLayer } from '../../site/ContextLayer'
import { ComparePanel } from '../../site/ComparePanel'

// Props are stable per room, so metadata or UI-state changes in this
// component no longer re-render every room.
const RoomMesh = memo(RoomMeshBase)


const segmentClass = (active: boolean) =>
  `flex-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
    active ? 'bg-accent text-graphite-950' : 'text-muted hover:bg-ink/10 hover:text-ink'
  }`

export interface Canvas3DProps {
  className?: string
  readOnly?: boolean
  modelStage?: boolean
  /** Camera to open the 3D view with (e.g. Axo chosen from a lens). */
  initialPreset?: Exclude<CameraPreset, 'top'>
  /** False while something (e.g. the brief editor) covers the canvas. */
  dock?: boolean
  /** Saved view to open at (a share link's #view). */
  initialViewId?: string
}

export function Canvas3D({ className, readOnly = false, modelStage = false, initialPreset = DEFAULT_LAYOUT_PRESET, dock = true, initialViewId }: Canvas3DProps) {
  const orbitRef = useRef<{ enabled: boolean }>(null)
  const rooms = useCanvasStore((s) => s.rooms)
  const selectedFloor = useCanvasStore((s) => s.selectedFloor)
  const storedViewMode = useCanvasStore((s) => s.viewMode)
  const setViewMode = useCanvasStore((s) => s.setViewMode)
  // The plan tab *is* the 3D Top view: floor_plan in the store <=> Top here.
  const planLens = storedViewMode === 'floor_plan'
  const viewMode = planLens ? '3d' : storedViewMode
  const mvpQuality = useCanvasStore((s) => s.layoutMetadata.mvpQuality)
  const mvpFootprint = useCanvasStore((s) => s.layoutMetadata.mvpFootprint)
  const clipboardMessage = useCanvasStore((s) => s.clipboardMessage)
  const clearClipboardMessage = useCanvasStore((s) => s.clearClipboardMessage)
  // 10:00 by default: morning light, so an east-facing front reads as lit.
  const [sunHour, setSunHour] = useState(10)
  const [orbitPreset, setOrbitPreset] = useState<CameraPreset>(initialPreset)
  const preset: CameraPreset = planLens ? 'top' : orbitPreset
  // The model stage is a presentation view: it opens in perspective as before,
  // whatever camera the layout stage (axo by default) was using.
  useEffect(() => {
    if (modelStage) setOrbitPreset('perspective')
  }, [modelStage])
  const [frameNonce, setFrameNonce] = useState(0)
  const [focusedRoomId, setFocusedRoomId] = useState<string | null>(null)
  const [focusedMassId, setFocusedMassId] = useState<string | null>(null)
  const floors = useCanvasStore((s) => s.floors)
  const floorHeight = useCanvasStore((s) => s.floorHeight)
  const [ghostFloors, setGhostFloors] = useState(false)
  const [pendingRestore, setPendingRestore] = useState<{ view: SavedView; floor: number | 'all' } | null>(null)
  const multiFloor = useCanvasStore((s) => s.floors.length > 1)
  const hasSavedViews = useCanvasStore((s) => parseSavedViews({ savedViews: s.layoutMetadata.savedViews }).length > 0)
  const viewCameraRef = useRef<ViewCameraApi>(null)
  const aoRef = useRef<{ enabled: boolean }>(null)
  const restoreView = (view: SavedView) => {
    const state = useCanvasStore.getState()
    applyPreset(view.preset)
    setSunHour(view.sunHour)
    setGhostFloors(view.ghostFloors)
    const floor = restorableFloor(view, state.floors.map((level) => level.level))
    state.setSelectedFloor(floor)
    setPendingRestore({ view, floor })
  }
  const openedView = useRef(false)
  useEffect(() => {
    if (!initialViewId || openedView.current) return
    const views = parseSavedViews({ savedViews: useCanvasStore.getState().layoutMetadata.savedViews })
    const view = views.find((candidate) => candidate.id === initialViewId)
    if (!view) return
    openedView.current = true
    restoreView(view)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the plan with its views is in
  }, [initialViewId, hasSavedViews])
  // Architectural site presentation for the real 3D view.
  const studio = viewMode === '3d'
  const topView = studio && preset === 'top'
  // Block planning (plan 005) while laying out; the white model in the model
  // stage and whenever the sun studies need the real full-height building.
  const viewStyle = useViewStyle((s) => s.style)
  const [openTool, setOpenTool] = useState<string | null>(null)
  const heatmapShown = useSunAnalysis((s) => s.show && s.result !== null)
  const heatmapStale = useSunResultStale()
  const sunStudy = openTool === 'sun' || openTool === 'analysis' || (heatmapShown && !heatmapStale)
  const blocks = blocksActive({ studio, modelStage, style: viewStyle, sunStudy })
  // 3D <-> Top is one animated shot (Scene starts it): annotations step
  // aside for the flight, and in blocks the rooms fly apart and back.
  const transitionAt = useViewTransition((s) => s.startedAt)
  const flying = transitionAt !== null
  const exploding = blocks && flying
  // Ambient occlusion is a presentation option, off by default and not
  // remembered: a full-screen pass at 4x multisampling was the heaviest thing
  // in Persp on laptop GPUs, and a remembered "on" made Persp feel slow for
  // good. Dropped automatically if frames slow down.
  const [aoWanted, chooseAo] = useState(false)
  // Comments belong to a saved project (not the public share page).
  const projectId = useParams<{ id: string }>().id
  const comments = Boolean(projectId) && studio && !readOnly
  useEffect(() => {
    if (comments && projectId) void useComments.getState().load(projectId)
  }, [comments, projectId])
  const aoOn = studio && preset === 'perspective' && aoWanted
  // Top shows one level; "all" means the lowest, as the 2D plan did.
  const sortedFloors = [...floors].sort((a, b) => a.level - b.level)
  const planLevel = topView && selectedFloor === 'all' ? sortedFloors[0]?.level ?? 0 : selectedFloor
  const planFloor = sortedFloors.find((floor) => floor.level === planLevel)
  const building = mvpFootprint as { x: number; y: number; w: number; h: number } | undefined
  const planBounds = building?.w && building.h
    ? { x: building.x, z: building.y, w: building.w, d: building.h }
    : planFloor?.footprint
  const applyPreset = (value: CameraPreset) => {
    if (value === 'top' && !modelStage) {
      if (!planLens) setViewMode('floor_plan')
    } else {
      setOrbitPreset(value)
      if (planLens) setViewMode('3d')
    }
  }
  const siteAndMasses = useSiteAndMasses()
  const zoningIssueCount = useMemo(
    () => zoningIssues(siteAndMasses.site, siteAndMasses.masses).length,
    [siteAndMasses.site, siteAndMasses.masses],
  )
  const choosePreset = (value: CameraPreset) => {
    if (value === preset) setFrameNonce((n) => n + 1)
    else applyPreset(value)
  }
  const orientationMeta = useCanvasStore((s) => s.layoutMetadata.orientation)
  const orientation = useMemo(() => parseOrientation({ orientation: orientationMeta }), [orientationMeta])
  const cubeRef = useRef<HTMLDivElement>(null)
  const viewLink = useRef<ViewLinkApi>(null)
  // A side asked for from the flat plan: 3D opens first, then turns to it.
  const [pendingFace, setPendingFace] = useState<CubeFace | null>(null)
  const faceSide = (face: CubeFace) => {
    if (face === 'above' && !modelStage) return choosePreset('top')
    if (!topView) return viewLink.current?.look(FACE_ANGLES[face])
    applyPreset('axo')
    setPendingFace(face)
  }
  useEffect(() => {
    if (!pendingFace || topView || flying) return
    viewLink.current?.look(FACE_ANGLES[pendingFace])
    setPendingFace(null)
  }, [pendingFace, topView, flying])
  // An elevation shows the whole building, the other storeys faintly.
  const sideView = useViewSide((s) => s.side !== null)
  const roomDisplay = (room: (typeof rooms)[number]) =>
    shouldRenderCanvasObject(room, viewMode)
      ? floorDisplay(room.floorLevel ?? 0, planLevel, studio && (ghostFloors || sideView))
      : 'hidden'
  const visibleRooms = rooms.filter((room) => roomDisplay(room) === 'active')
  // Walls, floors and windows draw as one merged model (3 draw calls). The
  // selection stays a RoomMesh so it can be dragged without rebuilding the
  // model; a selected door/window keeps its host wall out too, since the
  // wall's openings follow it.
  const selectedId = useCanvasStore((s) => s.selectedId)
  const solidModel = modelStage || viewMode === '3d'
  const selectedObject = selectedId ? visibleRooms.find((room) => room.id === selectedId) : undefined
  const keepApart = new Set([selectedId, selectedObject?.hostWallId].filter(Boolean) as string[])
  const merged = (room: (typeof rooms)[number]) => solidModel && isMergeable(room) && !keepApart.has(room.id)
  const mergedObjects = visibleRooms.filter(merged)
  const individualRooms = visibleRooms.filter((room) => !merged(room))
  const openings = visibleRooms.filter((room) => room.objectType === 'door' || room.objectType === 'window')
  // Frame the building, not the whole plot: a house on a large plot should
  // fill the view (the plot, site and masses still widen it when present).
  const focus = useMemo(() => {
    const spaces = visibleRooms.filter((room) => room.objectType === 'room')
    if (!spaces.length) return null
    const xs = spaces.flatMap((room) => [room.position.x - room.size.w / 2, room.position.x + room.size.w / 2])
    const zs = spaces.flatMap((room) => [room.position.z - room.size.d / 2, room.position.z + room.size.d / 2])
    const x = Math.min(...xs)
    const z = Math.min(...zs)
    return { x, z, w: Math.max(...xs) - x, d: Math.max(...zs) - z }
  }, [visibleRooms])
  const ghostRooms = studio ? rooms.filter((room) => roomDisplay(room) === 'ghost') : []
  const invalidRoomIds = useMemo(
    () => hardViolationRoomIds(parseMvpQuality({ mvpQuality })),
    [mvpQuality],
  )
  const camera =
    viewMode === '3d'
      ? { position: [10, 12, 10] as [number, number, number], fov: PERSPECTIVE_FOV }
      : { position: [0, 28, 0.01] as [number, number, number], fov: 42 }
  const background = blocks
    ? `linear-gradient(180deg, ${BLOCK_COLORS.skyTop} 0%, ${BLOCK_COLORS.sky} 45%, ${BLOCK_COLORS.sky} 100%)`
    : studio
    ? `linear-gradient(180deg, #dde3ea 0%, ${MODEL_COLORS.sky} 55%, ${MODEL_COLORS.sky} 100%)`
    : `radial-gradient(circle at 50% 10%, ${EDITOR_PALETTE.workspaceHighlight} 0%, ${EDITOR_PALETTE.workspaceStart} 48%, ${EDITOR_PALETTE.workspaceEnd} 100%)`

  // No shadows and plain resolution where the graphics are weak.
  const weak = graphicsLevel() !== 'good'
  useCanvasKeyboardShortcuts({ disabled: readOnly })

  useEffect(() => {
    if (!clipboardMessage) return
    const timer = window.setTimeout(() => clearClipboardMessage(), 2200)
    return () => window.clearTimeout(timer)
  }, [clearClipboardMessage, clipboardMessage])

  return (
    <div
      className={className}
      style={{ background }}
      onContextMenu={readOnly ? undefined : (event) => event.preventDefault()}
    >
      <Canvas
        key={`${viewMode}:${modelStage}`}
        frameloop="demand"
        shadows={viewMode === '3d' && !weak ? 'percentage' : false}
        // 2x on a hi-DPI laptop screen is ~1.8x the pixels of 1.5x for little visible gain.
        dpr={weak ? 1 : [1, 1.5]}
        // Drop to half resolution while moving (see PauseWhileMoving).
        performance={{ min: 0.5 }}
        camera={camera}
        // The studio composer multisamples itself; canvas MSAA there only
        // costs fill rate (~25-40% of the frame) for a full-screen blit.
        gl={{ antialias: !studio }}
        onPointerMissed={
          readOnly
            ? undefined
            : (event) => {
                const state = useCanvasStore.getState()
                if (
                  canClearSelectionFromEmptyCanvas({
                    interactionMode: state.interactionMode,
                    pointerIntent: state.pointerIntent,
                    placementArmed: state.placementMode !== null || state.interactionMode === 'place',
                    measureActive:
                      state.measureMode || state.interactionMode === 'measure' || state.showDimensions,
                    cameraAction: event.button === 1 || event.button === 2,
                    button: event.button,
                  })
                ) {
                  state.deselectAll()
                }
              }
        }
      >
        <Scene orbitRef={orbitRef} readOnly={readOnly} viewMode={viewMode} modelStage={modelStage} sunHour={sunHour} preset={preset} site={studio} level={planLevel} frameNonce={frameNonce} focus={focus} blocks={blocks} />
        <FlatColours on={blocks} />
        {studio && <ViewLink apiRef={viewLink} cubeRef={cubeRef} enabled={!topView && !flying} />}
        {studio && (
          <ViewCamera
            apiRef={viewCameraRef}
            preset={preset}
            pendingRestore={pendingRestore}
            onRestored={() => setPendingRestore(null)}
          />
        )}
        <group visible={!exploding}>
          {solidModel && (
            <MergedModel objects={mergedObjects} openings={openings} invalidRoomIds={invalidRoomIds} readOnly={readOnly} plan={topView} blocks={blocks} />
          )}
          {!exploding && individualRooms.map((r) => (
            <RoomMesh
              key={r.id}
              room={r}
              orbitRef={orbitRef}
              readOnly={readOnly}
              viewMode={viewMode}
              invalid={invalidRoomIds.has(r.id)}
              modelStage={modelStage}
              plan={topView}
              blocks={blocks}
            />
          ))}
        </group>
        {exploding && transitionAt !== null && <ExplodedRooms rooms={visibleRooms} startedAt={transitionAt} />}
        {!modelStage && !flying && !sideView && <NeighbourHighlights readOnly={readOnly} planY={topView ? (planFloor?.elevation ?? 0) + floorHeight + 0.35 : undefined} />}
        {topView && !flying && (
          <TopPlanOverlay
            orbitRef={orbitRef}
            readOnly={readOnly}
            rooms={visibleRooms}
            invalidRoomIds={invalidRoomIds}
            focusedRoomId={focusedRoomId}
            bounds={planBounds}
            y={(planFloor?.elevation ?? 0) + floorHeight + 0.4}
            blocks={blocks}
          />
        )}
        {!readOnly && !flying && <PlacementGhost />}
        {!readOnly && !flying && <WallLineHighlight />}
        {studio && !flying && <LevelLines orbitRef={orbitRef} readOnly={readOnly} />}
        <MoveGuides y={topView ? (planFloor?.elevation ?? 0) + floorHeight + 0.45 : undefined} />
        {comments && !flying && <CommentLayer />}
        {studio && <SunHoursLayer />}
        {studio && <ContextLayer />}
        {studio && <MassLayer orbitRef={orbitRef} readOnly={readOnly} topView={topView} focusedMassId={focusedMassId} />}
        {studio && (
          <SiteLayer orbitRef={orbitRef} readOnly={readOnly} topView={topView} planY={(planFloor?.elevation ?? 0) + floorHeight + 0.4} />
        )}
        {ghostRooms.map((r) => (
          <RoomMesh key={r.id} room={r} orbitRef={orbitRef} readOnly viewMode={viewMode} modelStage={modelStage} ghost blocks={blocks} />
        ))}
        {/* Ambient occlusion only in Persp: Top and Axo are drawings (orthographic),
            and AO under an orthographic camera was costly enough to slow the
            whole window. Top also drops sun shadows (see Scene). */}
        {!aoOn && <RendererAutoClear />}
        {aoOn && (
          <EffectComposer multisampling={4}>
            <N8AO ref={aoRef as never} aoRadius={1.2} distanceFalloff={0.6} intensity={2.4} quality="medium" halfRes color="#1f1d1a" />
            <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          </EffectComposer>
        )}
        {studio && <PauseWhileMoving pass={aoRef} />}
        {studio && <AdaptiveDpr />}
        {studio && preset !== 'perspective' && <OrthoZoom />}
        {aoOn && <PerformanceMonitor onDecline={() => chooseAo(false)} />}
        {SHOW_PERF && <PerfReadout />}
      </Canvas>
      {studio && <ContextCredit />}
      <MoveReadout />
      {studio && (
        <ViewCube
          cubeRef={cubeRef}
          orientation={orientation}
          onFace={faceSide}
          onTurn={(step) => (topView ? faceSide('bottom') : viewLink.current?.turn(step))}
          onOrbit={(theta, phi) => { if (!topView) viewLink.current?.orbitBy(theta, phi) }}
          onHome={() => choosePreset(preset)}
        />
      )}
      {topView && !readOnly && (
        <TopPlanKeyboardLayer rooms={visibleRooms} invalidRoomIds={invalidRoomIds} onFocusRoom={setFocusedRoomId} onFocusMass={setFocusedMassId} />
      )}
      {studio && dock && (
        <EditorDock
          className="bottom-12"
          preset={preset}
          onPreset={choosePreset}
          readOnly={readOnly}
          modelStage={modelStage}
          alerts={{ massing: zoningIssueCount }}
          onOpenChange={setOpenTool}
          tools={{
            assistant: !readOnly && !modelStage && <AssistantPanel />,
            site: <SitePanel defaultOpen topView={topView} onRequestTop={() => applyPreset('top')} />,
            massing: <MassingPanel docked readOnly={readOnly} topView={topView} plot={planBounds ?? null} />,
            views: (!readOnly || hasSavedViews) && (
              <SavedViewsPanel
                readOnly={readOnly}
                capture={() => ({
                  ...viewCameraRef.current!.capture(),
                  preset,
                  sunHour,
                  selectedFloor,
                  ghostFloors,
                })}
                onRestore={restoreView}
              />
            ),
            sun: (
              <SunPanel hour={sunHour} onHour={setSunHour}>
                <label className="mt-1 flex items-center justify-between gap-3 border-t border-ink/10 pt-2">
                  <span>
                    <span className="block text-ink">Ambient occlusion</span>
                    <span className="text-muted-light">Softer contact shading, Persp only. Slower.</span>
                  </span>
                  <input type="checkbox" role="switch" aria-checked={aoWanted} checked={aoWanted} onChange={(event) => chooseAo(event.target.checked)} className="h-4 w-4 accent-accent" />
                </label>
              </SunPanel>
            ),
            analysis: <AnalysisPanel />,
            compare: !modelStage && <ComparePanel />,
            comments: comments && <CommentsPanel />,
            floors: multiFloor && (
              <div role="group" aria-label="Other floors" className={DOCK_CARD}>
                <span className="font-semibold text-ink">Other floors</span>
                {selectedFloor === 'all' ? (
                  <span className="text-muted-light">Choose a level to hide or ghost the others.</span>
                ) : (
                  <div className="flex gap-0.5 rounded-lg bg-graphite-900/60 p-0.5">
                    <button type="button" aria-label="Hide other floors" aria-pressed={!ghostFloors} onClick={() => setGhostFloors(false)} className={segmentClass(!ghostFloors)}>Hide</button>
                    <button type="button" aria-label="Ghost other floors" aria-pressed={ghostFloors} onClick={() => setGhostFloors(true)} className={segmentClass(ghostFloors)}>Ghost</button>
                  </div>
                )}
              </div>
            ),
          }}
        />
      )}
      {topView && selectedFloor === 'all' && planFloor && floors.length > 1 && (
        <div role="status" className="pointer-events-none absolute left-1/2 top-28 z-20 -translate-x-1/2 rounded-full border border-warn/30 bg-graphite-800/95 px-3 py-1.5 text-[11px] font-medium text-warn shadow-sm">
          Top view shows {planFloor.name}. Choose a level to edit another floor.
        </div>
      )}
      {studio && !modelStage && !readOnly && (
        <div className="absolute left-3 top-[60px] z-20 max-w-[calc(100%-1.5rem)] overflow-x-auto">
          <OptionsBar readOnly={readOnly} />
        </div>
      )}
      {studio && preset !== 'perspective' && (
        <div role="group" aria-label="Zoom" className="absolute bottom-28 right-3 z-20 flex flex-col overflow-hidden rounded-xl border border-ink/10 bg-graphite-800/95 shadow-lg backdrop-blur">
          {([['in', '+', 'Zoom in'], ['out', '−', 'Zoom out']] as const).map(([dir, glyph, label]) => (
            <button key={dir} type="button" aria-label={label} title={label} onClick={() => window.dispatchEvent(new CustomEvent(ZOOM_EVENT, { detail: dir }))} className="h-8 w-8 text-base leading-none text-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:bg-ink/10 focus-visible:outline-none">
              {glyph}
            </button>
          ))}
          <button type="button" aria-label="Zoom to fit" title="Zoom to fit" onClick={() => setFrameNonce((n) => n + 1)} className="h-8 w-8 border-t border-ink/10 text-[10px] font-semibold text-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:bg-ink/10 focus-visible:outline-none">
            FIT
          </button>
        </div>
      )}
      {clipboardMessage && (
        <div
          role="status"
          className="pointer-events-none absolute left-1/2 top-28 z-30 -translate-x-1/2 rounded-lg border border-ink/10 bg-graphite-800/95 px-3 py-2 text-xs font-medium text-ink shadow-[0_8px_28px_rgba(0,0,0,0.16)]"
        >
          {clipboardMessage}
        </div>
      )}
    </div>
  )
}

/** The AO composer turns the renderer's autoClear off for good (postprocessing's
 * setRenderer) and never turns it back on; without the composer (Top view,
 * after visiting Persp/Axo) each frame would draw over the last one. */
function RendererAutoClear() {
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    gl.autoClear = true
    invalidate()
  }, [gl, invalidate])
  return null
}

/** Blocks style shows the palette as chosen: the renderer's default filmic
 * tone mapping desaturates and darkens flat colours. Restored when off. */
function FlatColours({ on }: { on: boolean }) {
  const gl = useThree((s) => s.gl)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    if (!on) return
    const previous = gl.toneMapping
    gl.toneMapping = THREE.NoToneMapping
    invalidate()
    return () => {
      gl.toneMapping = previous
      invalidate()
    }
  }, [on, gl, invalidate])
  return null
}

const ZOOM_EVENT = 'archiai:ortho-zoom'

/** +/- for the orthographic views (Top, Axo): scale the camera's zoom. */
function OrthoZoom() {
  const camera = useThree((s) => s.camera)
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const onZoom = (event: Event) => {
      const factor = (event as CustomEvent<'in' | 'out'>).detail === 'in' ? 1.25 : 0.8
      camera.zoom = Math.min(400, Math.max(1, camera.zoom * factor))
      camera.updateProjectionMatrix()
      invalidate()
    }
    window.addEventListener(ZOOM_EVENT, onZoom)
    return () => window.removeEventListener(ZOOM_EVENT, onZoom)
  }, [camera, invalidate])
  return null
}
