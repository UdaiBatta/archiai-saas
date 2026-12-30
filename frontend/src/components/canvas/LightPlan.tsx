import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { type Room, useCanvasStore } from '../../store/canvasStore'
import { COMPONENT_REGISTRY, capabilitiesOf, isEngineWall } from '../../store/componentRegistry'
import { MAX_ROOM_POINTS, MIN_ROOM_POINTS, roomOutline } from '../../store/roomOutline'
import { wallRun } from '../../store/wallLines'
import { useSiteAndMasses } from '../../site/massStore'
import { AssistantPanel } from './AssistantPanel'
import { EditorDock } from './EditorDock'
import { EDITOR_PALETTE } from './editorPalette'
import { LightMoveGuides, MoveReadout } from './moveLines'
import { LightDimensions, LightPlanLabel, LightPlanObject, layerOf, svgPoints } from './LightPlanObject'
import { quarterTurnPlanSize } from '../../utils/quarterTurn'
import { ALIGN_PX } from './moveSession'
import type { CameraPreset } from './modelView'
import { clientPointToPlan, derivePlanBounds, planViewportMetrics, type PlanBounds } from './plan2dGeometry'
import { usePlacementPoint } from './placementDrag'
import { PlotSizeInput } from './PlotSizeInput'
import { hardViolationRoomIds, parseMvpQuality } from './qualityModel'
import { TopPlanKeyboardLayer } from './TopPlanKeyboardLayer'
import { planHandlePoints, roomWorldBounds } from './topViewModel'
import { useCanvasKeyboardShortcuts } from './useCanvasKeyboardShortcuts'
import { useLightPlanDrag } from './useLightPlanDrag'

interface LightPlanProps {
  className?: string
  readOnly?: boolean
  modelStage?: boolean
  /** False while something (e.g. the brief editor) covers the drawing. */
  dock?: boolean
  onPreset: (preset: CameraPreset) => void
  /** Shown when the user asked for 3D and this computer cannot draw it. */
  notice?: string
}

const ZOOM_BUTTON = 'h-8 w-8 text-base leading-none text-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:bg-ink/10 focus-visible:outline-none'
const HANDLE_PX = 11

/**
 * The plan as a plain drawing (SVG), with the same editing as the 3D Top
 * view: select, move, resize, reshape, drag walls and the plot, place and
 * measure. It needs no graphics card, so it is what slow computers get.
 * Site and massing are shown but edited in 3D.
 */
export function LightPlan({ className, readOnly = false, modelStage = false, dock = true, onPreset, notice }: LightPlanProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const rooms = useCanvasStore((s) => s.rooms)
  const floors = useCanvasStore((s) => s.floors)
  const selectedFloor = useCanvasStore((s) => s.selectedFloor)
  const selectedId = useCanvasStore((s) => s.selectedId)
  const showDimensions = useCanvasStore((s) => s.showDimensions)
  const measurePoints = useCanvasStore((s) => s.measurePoints)
  const measureMode = useCanvasStore((s) => s.measureMode)
  const clipboardMessage = useCanvasStore((s) => s.clipboardMessage)
  const mvpQuality = useCanvasStore((s) => s.layoutMetadata.mvpQuality)
  const { site, masses } = useSiteAndMasses()
  const [focusedId, setFocusedId] = useState<string | null>(null)

  // One level at a time; "all" means the lowest, as in the 3D Top view.
  const levels = useMemo(() => [...floors].sort((a, b) => a.level - b.level), [floors])
  const floor = levels.find((f) => f.level === selectedFloor) ?? levels[0]
  const level = floor?.level ?? 0
  const visible = useMemo(
    () => rooms.filter((room) => (room.floorLevel ?? 0) === level).sort((a, b) => layerOf(a) - layerOf(b)),
    [rooms, level],
  )
  const invalidIds = useMemo(() => hardViolationRoomIds(parseMvpQuality({ mvpQuality })), [mvpQuality])
  const selected = visible.find((room) => room.id === selectedId)

  // The whole plot is in view until the user zooms or pans.
  const plotRect = floor?.footprint
  const fitNow = useMemo(() => {
    const fit = derivePlanBounds(plotRect, visible)
    // Clear of the bars that float over the top and the bottom.
    const bar = fit.d * 0.12
    return { ...fit, z: fit.z - bar, d: fit.d + 2 * bar }
  }, [plotRect, visible])
  const [view, setView] = useState<PlanBounds | null>(null)
  const dragging = useCanvasStore((s) => s.pointerIntent) !== 'idle'
  const fitRef = useRef(fitNow)
  // Hold still during a drag: a plan without a plot is framed by its rooms.
  if (!dragging) fitRef.current = fitNow
  const box = view ?? fitRef.current
  useEffect(() => setView(null), [plotRect?.w, plotRect?.d])

  const [size, setSize] = useState({ width: 1, height: 1 })
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const measure = () => {
      const { width, height } = svg.getBoundingClientRect()
      setSize({ width: width || 1, height: height || 1 })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])
  const pxPerMetre = planViewportMetrics({ left: 0, top: 0, ...size }, box).scale
  const metres = (px: number) => px / pxPerMetre
  const toPlan = (event: { clientX: number; clientY: number }) =>
    clientPointToPlan(event.clientX, event.clientY, svgRef.current!.getBoundingClientRect(), box)

  const zoom = (factor: number, at = { x: box.x + box.w / 2, z: box.z + box.d / 2 }) => {
    const w = Math.min(600, Math.max(2, box.w / factor))
    const k = w / box.w
    setView({ x: at.x - (at.x - box.x) * k, z: at.z - (at.z - box.z) * k, w, d: box.d * k })
  }
  // React's wheel listener is passive, so the page would scroll too.
  const zoomRef = useRef<(event: WheelEvent) => void>(() => {})
  zoomRef.current = (event) => {
    event.preventDefault()
    zoom(Math.exp(-event.deltaY * 0.0015), toPlan(event))
  }
  useEffect(() => {
    const svg = svgRef.current
    const onWheel = (event: WheelEvent) => zoomRef.current(event)
    svg?.addEventListener('wheel', onWheel, { passive: false })
    return () => svg?.removeEventListener('wheel', onWheel)
  }, [])

  const drag = useLightPlanDrag({ readOnly, toPlan, tolerance: metres(ALIGN_PX), svg: () => svgRef.current })
  const beginRef = useRef(drag.beginObject)
  beginRef.current = drag.beginObject
  const begin = useCallback((room: Room, event: PointerEvent) => beginRef.current(room, event), [])
  useCanvasKeyboardShortcuts({ disabled: readOnly })
  const ghost = usePlacementPoint(() => svgRef.current, (event) => {
    const { left, right, top, bottom } = svgRef.current!.getBoundingClientRect()
    const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom
    return inside ? toPlan(event) : null
  })
  useEffect(() => {
    if (!clipboardMessage) return
    const timer = window.setTimeout(() => useCanvasStore.getState().clearClipboardMessage(), 2200)
    return () => window.clearTimeout(timer)
  }, [clipboardMessage])

  /** Placing and measuring take the click before any object does. */
  const onPointerDownCapture = (event: PointerEvent) => {
    const state = useCanvasStore.getState()
    if (readOnly || event.button !== 0 || !(state.measureMode || state.placementMode)) return
    event.stopPropagation()
    const { x, z } = toPlan(event)
    if (state.measureMode) state.addMeasurePoint(x, z)
    else if (state.placementMode) state.addObjectAt(state.placementMode, x, z)
  }

  /** Empty space: drag to pan, click to deselect. Middle and right buttons pan anywhere. */
  const onPointerDown = (event: PointerEvent) => {
    if (event.button > 2) return
    const from = { x: event.clientX, y: event.clientY }
    const startBox = box
    const scale = pxPerMetre
    let moved = false
    drag.start(event, 'select', 'panning', {
      move: (_, now) => {
        const dx = now.clientX - from.x
        const dy = now.clientY - from.y
        if (!moved && Math.hypot(dx, dy) < 4) return
        moved = true
        setView({ ...startBox, x: startBox.x - dx / scale, z: startBox.z - dy / scale })
      },
      end: (cancelled) => {
        if (!moved && !cancelled && event.button === 0 && !readOnly) useCanvasStore.getState().deselectAll()
      },
    })
  }

  const plot = plotRect && { ...plotRect, ...drag.plot }
  return (
    <div className={`relative overflow-hidden bg-graphite-900 ${className ?? ''}`} onContextMenu={(event) => event.preventDefault()}>
      <svg
        ref={svgRef}
        role="application"
        aria-label="Floor plan drawing"
        data-testid="light-plan"
        className="h-full w-full touch-none select-none"
        style={{ cursor: ghost || measureMode ? 'crosshair' : undefined }}
        viewBox={`${box.x} ${box.z} ${box.w} ${box.d}`}
        onPointerDownCapture={onPointerDownCapture}
        onPointerDown={onPointerDown}
        {...drag.svgHandlers}
      >
        {plot && (
          <rect x={plot.x} y={plot.z} width={plot.w} height={plot.d} fill={EDITOR_PALETTE.planSheetStart} stroke={EDITOR_PALETTE.measure} strokeWidth={1.8} strokeDasharray="10 6" vectorEffect="non-scaling-stroke" />
        )}
        {site && <polygon points={svgPoints(site.boundary)} fill="none" stroke={EDITOR_PALETTE.dimension} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {masses.map((mass) => (
          <polygon key={mass.id} points={svgPoints(mass.footprint)} fill={EDITOR_PALETTE.dimension} fillOpacity={0.15} stroke={EDITOR_PALETTE.dimension} vectorEffect="non-scaling-stroke" pointerEvents="none" />
        ))}
        {visible.map((room) => (
          <LightPlanObject
            key={room.id}
            room={room}
            selected={room.id === selectedId}
            focused={room.id === focusedId}
            invalid={invalidIds.has(room.id)}
            onBegin={readOnly ? undefined : begin}
          />
        ))}
        {visible.filter((room) => layerOf(room) < 2).map((room) => (
          <LightPlanLabel key={room.id} room={room} selected={room.id === selectedId} invalid={invalidIds.has(room.id)} pxPerMetre={pxPerMetre} />
        ))}
        {visible.filter((room) => capabilitiesOf(room).canResize && (room.id === selectedId || (showDimensions && capabilitiesOf(room).category === 'space'))).map((room) => (
          <LightDimensions key={room.id} bounds={roomWorldBounds(room)} offsetPx={16} pxPerMetre={pxPerMetre} />
        ))}
        {plot && <LightDimensions bounds={plot} offsetPx={30} pxPerMetre={pxPerMetre} />}
        {selected && isEngineWall(selected) && <WallLine rooms={rooms} wall={selected} />}
        {!readOnly && plot && (['w', 'd', 'both'] as const).map((axis) => {
          const [w, d] = axis === 'w' ? [8, 28] : axis === 'd' ? [28, 8] : [14, 14]
          return (
            <rect
              key={axis}
              data-testid={`light-plot-${axis}`}
              x={plot.x + (axis === 'd' ? plot.w / 2 : plot.w) - metres(w) / 2}
              y={plot.z + (axis === 'w' ? plot.d / 2 : plot.d) - metres(d) / 2}
              width={metres(w)}
              height={metres(d)}
              rx={metres(3)}
              fill={EDITOR_PALETTE.measure}
              style={{ cursor: axis === 'w' ? 'ew-resize' : axis === 'd' ? 'ns-resize' : 'nwse-resize' }}
              onPointerDown={drag.beginPlot(axis, plotRect!)}
            />
          )
        })}
        {selected && !readOnly && capabilitiesOf(selected).canResize && <Handles room={selected} metres={metres} drag={drag} />}
        {measurePoints.length === 2 && (
          <line x1={measurePoints[0].x} y1={measurePoints[0].z} x2={measurePoints[1].x} y2={measurePoints[1].z} stroke={EDITOR_PALETTE.measure} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        )}
        {measurePoints.map((point, i) => <circle key={i} cx={point.x} cy={point.z} r={metres(4)} fill={EDITOR_PALETTE.measure} />)}
        <LightMoveGuides />
        {selected && !readOnly && capabilitiesOf(selected).canMove && typeof selected.hostWallId !== 'string' && <LightAxisArrows room={selected} metres={metres} begin={drag.beginAxis} />}
        {ghost && <Ghost {...ghost} />}
      </svg>
      <MoveReadout />

      {plot && (
        <div className="absolute left-3 top-28 z-10 flex gap-1" role="group" aria-label="Plot size">
          <PlotSizeInput label="W" name="Plot width in metres" value={Math.round(plot.w * 10) / 10} readOnly={readOnly} onCommit={(value) => useCanvasStore.getState().setPlotSize(value, plot.d)} />
          <PlotSizeInput label="D" name="Plot depth in metres" value={Math.round(plot.d * 10) / 10} readOnly={readOnly} onCommit={(value) => useCanvasStore.getState().setPlotSize(plot.w, value)} />
        </div>
      )}
      {!readOnly && <TopPlanKeyboardLayer rooms={visible} invalidRoomIds={invalidIds} onFocusRoom={setFocusedId} onFocusMass={() => {}} />}
      {dock && (
        <EditorDock className="bottom-12" preset="top" onPreset={onPreset} readOnly={readOnly} modelStage={modelStage} tools={{ assistant: !readOnly && !modelStage && <AssistantPanel /> }} />
      )}
      <div role="group" aria-label="Zoom" className="absolute bottom-28 right-3 z-20 flex flex-col overflow-hidden rounded-xl border border-ink/10 bg-graphite-800/95 shadow-lg">
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25)} className={ZOOM_BUTTON}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(0.8)} className={ZOOM_BUTTON}>−</button>
        <button type="button" aria-label="Zoom to fit" onClick={() => setView(null)} className={`${ZOOM_BUTTON} border-t border-ink/10 !text-[10px] font-semibold`}>FIT</button>
      </div>
      {(clipboardMessage || notice) && (
        <div role="status" className="pointer-events-none absolute left-1/2 top-28 z-30 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg border border-ink/10 bg-graphite-800/95 px-3 py-2 text-xs font-medium text-ink shadow-lg">
          {clipboardMessage || notice}
        </div>
      )}
    </div>
  )
}

/** Corner grips, or for a room also its points and edge midpoints (drag to add a point, double-click to remove one). */
function Handles({ room, metres, drag }: { room: Room; metres: (px: number) => number; drag: ReturnType<typeof useLightPlanDrag> }) {
  const outline = roomOutline(room)
  const isRoom = room.objectType === 'room'
  const mark = { stroke: EDITOR_PALETTE.handleRing, strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' as const, fill: EDITOR_PALETTE.selection }
  const s = metres(HANDLE_PX)
  return (
    <g>
      {isRoom && outline.length < MAX_ROOM_POINTS && outline.map((p, i) => {
        const q = outline[(i + 1) % outline.length]
        const mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }
        return (
          <circle key={`m${i}`} data-testid={`light-midpoint-${i}`} cx={mid.x} cy={mid.z} r={s * 0.4} {...mark} fillOpacity={0.5} style={{ cursor: 'copy' }}
            onPointerDown={drag.beginShape(room, i + 1, [...outline.slice(0, i + 1), mid, ...outline.slice(i + 1)])} />
        )
      })}
      {room.polygonVertices
        ? outline.map((p, i) => (
          <circle key={`p${i}`} data-testid={`light-point-${i}`} cx={p.x} cy={p.z} r={s * 0.6} {...mark} style={{ cursor: 'move' }}
            onPointerDown={drag.beginShape(room, i, outline)}
            onDoubleClick={() => {
              if (outline.length > MIN_ROOM_POINTS) useCanvasStore.getState().setRoomOutline(room.id, outline.filter((_, j) => j !== i), { commit: true })
            }} />
        ))
        : planHandlePoints(room)
          .filter(({ handle }) => !isRoom || (handle.sx !== 0 && handle.sz !== 0))
          .map((point) => (
            <rect key={point.handle.key} data-testid={`light-resize-${point.handle.key}`} x={point.x - s / 2} y={point.z - s / 2} width={s} height={s} {...mark} style={{ cursor: point.cursor }}
              onPointerDown={drag.beginResize(room, point.handle)} />
          ))}
    </g>
  )
}

/** Arrows from the selected object: drag one to move along that axis only (as in 3D). */
function LightAxisArrows({ room, metres, begin }: { room: Room; metres: (px: number) => number; begin: ReturnType<typeof useLightPlanDrag>['beginAxis'] }) {
  const world = quarterTurnPlanSize(room.size, room.rotation.y)
  const edge = { x: world.w / 2, z: world.d / 2 }
  const from = metres(18), to = metres(58), tip = metres(12), half = metres(5)
  return (
    <g transform={`translate(${room.position.x} ${room.position.z})`}>
      {(['x', 'z'] as const).map((axis) => (
        <g key={axis} data-testid={`light-axis-${axis}`} transform={axis === 'z' ? `translate(0 ${edge.z}) rotate(90)` : `translate(${edge.x} 0)`} style={{ cursor: axis === 'x' ? 'ew-resize' : 'ns-resize' }} onPointerDown={begin(room, axis)}>
          <rect x={from} y={-metres(9)} width={to + tip - from} height={metres(18)} fill="transparent" />
          <line x1={from} x2={to} y1={0} y2={0} stroke={axis === 'x' ? EDITOR_PALETTE.axisX : EDITOR_PALETTE.axisZ} strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
          <polygon points={`${to},${-half} ${to + tip},0 ${to},${half}`} fill={axis === 'x' ? EDITOR_PALETTE.axisX : EDITOR_PALETTE.axisZ} />
        </g>
      ))}
    </g>
  )
}

/** The whole line a selected wall belongs to: dragging moves all of it. */
function WallLine({ rooms, wall }: { rooms: Room[]; wall: Room }) {
  const run = wallRun(rooms, wall.id)
  if (!run || run.wallIds.length < 2) return null
  const [a, b] = run.axis === 'x' ? [{ x: run.at, z: run.from }, { x: run.at, z: run.to }] : [{ x: run.from, z: run.at }, { x: run.to, z: run.at }]
  return <line x1={a.x} y1={a.z} x2={b.x} y2={b.z} stroke={EDITOR_PALETTE.selection} strokeOpacity={0.35} strokeWidth={0.2} pointerEvents="none" />
}

function Ghost({ mode, point }: NonNullable<ReturnType<typeof usePlacementPoint>>) {
  const { w, d } = COMPONENT_REGISTRY[mode].defaultSize
  return <rect x={point.x - w / 2} y={point.z - d / 2} width={w} height={d} fill={EDITOR_PALETTE.selection} fillOpacity={0.28} stroke={EDITOR_PALETTE.selection} vectorEffect="non-scaling-stroke" pointerEvents="none" />
}
