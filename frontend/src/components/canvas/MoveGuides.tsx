import { Line } from '@react-three/drei'
import { useMoveLines } from './moveLines'
import { useMoveInfo } from './moveSession'

/** The lines in the 3D views, over everything, at height `y` (default: the object's floor). */
export function MoveGuides({ y }: { y?: number }) {
  const lines = useMoveLines()
  const move = useMoveInfo((s) => s.move)
  if (!move) return null
  const height = y ?? move.before.position.y - move.before.size.h / 2 + 0.05
  return (
    <>
      {lines.map(({ key, a, b, color, dashed }) => (
        <Line key={key} points={[[a.x, height, a.z], [b.x, height, b.z]]} color={color} lineWidth={1.6} dashed={dashed} dashSize={0.25} gapSize={0.15} depthTest={false} transparent renderOrder={29} raycast={() => null} />
      ))}
    </>
  )
}
