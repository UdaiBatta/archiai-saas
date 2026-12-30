import type { RefObject } from 'react'
import { Html, Line } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { useCanvasStore, type CanvasHistorySnapshot } from '../../store/canvasStore'
import { clampFloorHeight, MAX_FLOOR_HEIGHT, MIN_FLOOR_HEIGHT } from '../../store/floorHeight'
import { dragPlane, type DragPlane } from './dragPlane'
import { EDITOR_PALETTE } from './editorPalette'
import { useHandleMetres } from './HandleMark'
import type { ScreenEdge } from './orientationModel'
import { PlotSizeInput } from './PlotSizeInput'
import { useGripDrag } from './useGripDrag'
import { useViewSide } from './ViewLink'

const noRaycast = () => null
/** Dragged heights land on 5 cm; type for anything finer. */
const STEP_M = 0.05

/** In a side view: the storeys as level lines, dragged or typed to change the floor height. */
export function LevelLines({ orbitRef, readOnly }: { orbitRef: RefObject<{ enabled: boolean }>; readOnly: boolean }) {
  const side = useViewSide((s) => s.side)
  return side ? <Levels side={side} orbitRef={orbitRef} readOnly={readOnly} /> : null
}

function Levels({ side, orbitRef, readOnly }: { side: ScreenEdge; orbitRef: RefObject<{ enabled: boolean }>; readOnly: boolean }) {
  const metres = useHandleMetres()
  const floors = useCanvasStore((s) => s.floors)
  const height = useCanvasStore((s) => s.floorHeight)
  const setFloorHeight = useCanvasStore((s) => s.setFloorHeight)
  const drag = useGripDrag<{ level: number; plane: DragPlane; before: CanvasHistorySnapshot }>(orbitRef, {
    move: ({ level, plane, before }, event) => {
      const by = plane.moved(event)
      // The dragged line follows the pointer; every storey under it shares the change.
      if (by) setFloorHeight(before.floorHeight + Math.round(by.y / level / STEP_M) * STEP_M, { log: false, historySnapshot: before })
    },
    end: ({ before }, cancelled) => {
      const now = useCanvasStore.getState().floorHeight
      if (cancelled) setFloorHeight(before.floorHeight, { log: false, historySnapshot: before })
      else if (now !== before.floorHeight) setFloorHeight(now, { historySnapshot: before })
    },
  })

  const plot = floors.find((floor) => floor.footprint?.w)?.footprint ?? { x: -5, z: -5, w: 10, d: 10 }
  const alongX = side === 'top' || side === 'bottom'
  const reach = metres(36)
  const [low, high] = alongX ? [plot.x - reach, plot.x + plot.w + reach] : [plot.z - reach, plot.z + plot.d + reach]
  // Which end of the line is on the left of the screen.
  const [left, right] = side === 'bottom' || side === 'left' ? [low, high] : [high, low]
  const at = (along: number, y: number): [number, number, number] =>
    alongX ? [along, y, plot.z + plot.d / 2] : [plot.x + plot.w / 2, y, along]

  const sorted = [...floors].sort((a, b) => a.level - b.level)
  const roof = sorted[sorted.length - 1].level + 1
  const lines = [...sorted.map(({ level, name }) => ({ level, name })), { level: roof, name: 'Top' }]
  const begin = (level: number) => (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return
    const plane = dragPlane(event, event.point, true)
    if (plane) drag.begin(event, { level, plane, before: useCanvasStore.getState().createHistorySnapshot() })
  }

  return (
    <group>
      {lines.map(({ level, name }) => {
        const y = level * height
        return (
          <group key={level}>
            <Line points={[at(low, y), at(high, y)]} color={EDITOR_PALETTE.measure} lineWidth={1.4} dashed={level !== 0} dashSize={0.3} gapSize={0.18} depthTest={false} transparent renderOrder={28} raycast={noRaycast} />
            <Html position={at(left, y)} zIndexRange={[15, 0]} style={{ pointerEvents: 'none' }}>
              <div className="-translate-x-full -translate-y-1/2 whitespace-nowrap pr-2 text-right leading-tight">
                <p className="text-[11px] font-semibold text-ink">{name}</p>
                <p className="font-mono text-[10px] tabular-nums text-muted">{y > 0 ? '+' : y < 0 ? '−' : '±'}{Math.abs(y).toFixed(2)}</p>
              </div>
            </Html>
            {level !== 0 && !readOnly && (
              <mesh name={`level-line-${level}`} position={at((low + high) / 2, y)} {...drag.handlers} onPointerDown={begin(level)}>
                <boxGeometry args={alongX ? [high - low, metres(14), 0.02] : [0.02, metres(14), high - low]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} depthTest={false} colorWrite={false} side={THREE.DoubleSide} />
              </mesh>
            )}
          </group>
        )
      })}
      {sorted.map(({ level, name }) => (
        <Html key={level} position={at(right, (level + 0.5) * height)} zIndexRange={[15, 0]}>
          <div className="-translate-y-1/2 pl-2">
            <PlotSizeInput
              label="H"
              name={`Floor height at ${name} in metres`}
              value={height}
              min={MIN_FLOOR_HEIGHT}
              max={MAX_FLOOR_HEIGHT}
              readOnly={readOnly}
              onCommit={(value) => setFloorHeight(clampFloorHeight(value))}
            />
          </div>
        </Html>
      ))}
    </group>
  )
}
