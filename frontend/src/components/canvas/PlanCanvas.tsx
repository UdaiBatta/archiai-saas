import { Suspense, lazy, useState } from 'react'
import { useAuthStore } from '../../store/authStore'
import { useCanvasStore } from '../../store/canvasStore'
import { graphicsLevel } from '../../utils/graphics'
import { usesLightDrawing } from '../../utils/preferences'
import { ErrorBoundary } from '../ui/ErrorBoundary'
import type { Canvas3DProps } from './Canvas3D'
import { LightPlan } from './LightPlan'
import type { CameraPreset } from './modelView'

// The 3D engine is most of the app's download: fetched only when it is drawn.
const loadCanvas3D = () => import('./Canvas3D')
const Canvas3D = lazy(() => loadCanvas3D().then((module) => ({ default: module.Canvas3D })))

/** Fetch the 3D view ahead of its first use (e.g. while the brief is written). */
export function preloadCanvas3D() {
  // A failed fetch is tried again when the view opens.
  if (graphicsLevel() !== 'none') loadCanvas3D().catch(() => {})
}

/**
 * The drawing on screen: the 3D view, or the light 2D plan where the user or
 * the computer calls for it. Without working 3D graphics the plan stands in
 * for every 3D view, so the project can always be opened and edited.
 */
export function PlanCanvas(props: Canvas3DProps) {
  const userId = useAuthStore((s) => s.user?.id)
  const planView = useCanvasStore((s) => s.viewMode === 'floor_plan')
  const [chosen, setChosen] = useState<Exclude<CameraPreset, 'top'>>()

  const plan = (notice?: string) => (
    <LightPlan
      className={props.className}
      readOnly={props.readOnly}
      modelStage={props.modelStage}
      dock={props.dock}
      notice={planView ? undefined : notice}
      onPreset={(preset) => {
        if (preset !== 'top') setChosen(preset)
        useCanvasStore.getState().setViewMode(preset === 'top' ? 'floor_plan' : '3d')
      }}
    />
  )
  if (graphicsLevel() === 'none') return plan('This browser cannot show 3D here, so you are seeing the plan.')
  if (planView && usesLightDrawing(userId)) return plan()
  return (
    <ErrorBoundary fallback={plan('The 3D view stopped working, so you are seeing the plan. Reload the page to try 3D again.')}>
      <Suspense fallback={<div role="status" className={`flex items-center justify-center text-sm text-muted-light ${props.className ?? ''}`}>Loading the drawing…</div>}>
        <Canvas3D {...props} initialPreset={chosen ?? props.initialPreset} />
      </Suspense>
    </ErrorBoundary>
  )
}
