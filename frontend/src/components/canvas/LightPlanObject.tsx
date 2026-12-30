import { memo, type PointerEvent } from 'react'
import type { Room } from '../../store/canvasStore'
import { capabilitiesOf } from '../../store/componentRegistry'
import { roomOutline } from '../../store/roomOutline'
import { formatArea } from '../../utils/format'
import { EDITOR_PALETTE, displayRoomColor } from './editorPalette'
import { LABEL_PX, dimensionStrings, openingSymbol, roomLabelLayout, roomPlanArea, roomWorldBounds } from './topViewModel'
import type { PlanBounds } from './plan2dGeometry'

export const svgPoints = (points: { x: number; z: number }[]) => points.map((p) => `${p.x},${p.z}`).join(' ')

/** Drawing order: rooms, then furniture and stairs, walls, and the openings cut into them. */
export const layerOf = (room: Room) =>
  room.objectType === 'door' || room.objectType === 'window' ? 3 : room.objectType === 'wall' ? 2 : capabilitiesOf(room).category === 'space' ? 0 : 1

interface LightPlanObjectProps {
  room: Room
  selected: boolean
  focused: boolean
  invalid: boolean
  /** Absent when read-only: the press then pans the drawing. Must be stable, so a drag redraws one object. */
  onBegin?: (room: Room, event: PointerEvent) => void
}

/** One object of the light plan, without its label (labels lie above everything). */
export const LightPlanObject = memo(function LightPlanObject({ room, selected, focused, invalid, onBegin }: LightPlanObjectProps) {
  const { w, d } = room.size
  const colour = selected ? EDITOR_PALETTE.selection : displayRoomColor(room)
  const stroke = invalid ? EDITOR_PALETTE.invalid : selected || focused ? EDITOR_PALETTE.selection : EDITOR_PALETTE.planGrid
  const common = {
    stroke,
    strokeWidth: selected || focused || invalid ? 2 : 1,
    strokeDasharray: invalid ? '8 4' : undefined,
    vectorEffect: 'non-scaling-stroke' as const,
  }
  const local = `translate(${room.position.x} ${room.position.z}) rotate(${room.rotation.y || 0})`
  let shape
  if (capabilitiesOf(room).category === 'space') {
    shape = <polygon points={svgPoints(roomOutline(room))} fill={displayRoomColor(room)} fillOpacity={selected ? 1 : 0.85} {...common} />
  } else if (room.objectType === 'door' || room.objectType === 'window') {
    const { span, depth, turnDeg } = openingSymbol(room)
    const line = { ...common, stroke: selected || invalid ? stroke : EDITOR_PALETTE.dimension }
    const gap = { x: -span / 2, y: -depth / 2 - 0.02, width: span, height: depth + 0.04, fill: EDITOR_PALETTE.planSheetEnd }
    shape = (
      <g transform={`translate(${room.position.x} ${room.position.z}) rotate(${turnDeg})`}>
        {room.objectType === 'door' ? (
          <>
            <rect {...gap} />
            {/* A clear target the size of the swing: the drawn lines are thin. */}
            <path d={`M ${-span / 2} ${depth / 2} A ${span} ${span} 0 0 1 ${span / 2} ${depth / 2 - span} L ${span / 2} ${depth / 2}`} {...line} fill="transparent" />
          </>
        ) : (
          <>
            <rect {...gap} {...line} />
            <line x1={-span / 2} x2={span / 2} y1={0} y2={0} {...line} />
          </>
        )}
      </g>
    )
  } else {
    shape = (
      <g transform={local}>
        <rect x={-w / 2} y={-d / 2} width={w} height={d} fill={colour} {...common} />
        {room.objectType === 'stair' && [1, 2, 3, 4, 5].map((i) => (
          <line key={i} x1={-w / 2} x2={w / 2} y1={-d / 2 + (d * i) / 6} y2={-d / 2 + (d * i) / 6} {...common} stroke={EDITOR_PALETTE.dimension} strokeWidth={1} />
        ))}
      </g>
    )
  }
  return (
    <g data-testid={`light-object-${room.id}`} style={{ cursor: onBegin ? (selected ? 'move' : 'pointer') : undefined }} onPointerDown={onBegin && ((event) => onBegin(room, event))}>
      {shape}
    </g>
  )
})

export const LightPlanLabel = memo(function LightPlanLabel({ room, selected, invalid, pxPerMetre }: { room: Room; selected: boolean; invalid: boolean; pxPerMetre: number }) {
  const { w, d } = roomWorldBounds(room)
  const layout = roomLabelLayout({ label: room.label, w, d, pxPerMetre, isSpace: capabilitiesOf(room).category === 'space' })
  if (!layout.showName) return null
  const size = layout.nameFontPx / pxPerMetre
  return (
    <g pointerEvents="none" textAnchor="middle" fill={EDITOR_PALETTE.handleRing}>
      <text x={room.position.x} y={room.position.z} fontSize={size} fontWeight={selected ? 700 : 550}>{invalid ? '! ' : ''}{room.label}</text>
      {layout.showArea && (
        <text x={room.position.x} y={room.position.z + size * 1.2} fontSize={(LABEL_PX * 0.8) / pxPerMetre} fillOpacity={0.75}>{formatArea(roomPlanArea(room))}</text>
      )}
    </g>
  )
})

/** Width and depth of a rectangle, `offsetPx` outside it. */
export function LightDimensions({ bounds, offsetPx, pxPerMetre }: { bounds: PlanBounds; offsetPx: number; pxPerMetre: number }) {
  return (
    <g pointerEvents="none" stroke={EDITOR_PALETTE.dimension} fill={EDITOR_PALETTE.dimension}>
      {dimensionStrings(bounds, offsetPx / pxPerMetre).map((string) => (
        <g key={String(string.vertical)}>
          {[[string.start, string.end], ...string.ticks].map(([a, b], i) => (
            <line key={i} x1={a.x} y1={a.z} x2={b.x} y2={b.z} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <text
            stroke="none"
            textAnchor="middle"
            fontSize={10 / pxPerMetre}
            transform={`translate(${string.label.x} ${string.label.z}) ${string.vertical ? 'rotate(-90)' : ''} translate(0 ${-4 / pxPerMetre})`}
          >
            {string.text}
          </text>
        </g>
      ))}
    </g>
  )
}
