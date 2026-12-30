import type { CanvasFloor, Room } from './canvasStore'

/** Floor to floor, metres: the server's limits (LayoutPlan.floor_height_m). */
export const MIN_FLOOR_HEIGHT = 2.4
export const MAX_FLOOR_HEIGHT = 6

export const clampFloorHeight = (height: number) =>
  Math.round(Math.min(MAX_FLOOR_HEIGHT, Math.max(MIN_FLOOR_HEIGHT, height)) * 100) / 100

/** This close to the storey height, an object standing on the floor reaches the ceiling. */
const FULL_HEIGHT_SLACK_M = 0.25

/**
 * The building with another floor height: storeys restack, rooms, walls and
 * stairs grow with them, and everything else keeps its height off its floor.
 */
export function withFloorHeight({ rooms, floors, floorHeight }: { rooms: Room[]; floors: CanvasFloor[]; floorHeight: number }, height: number) {
  const elevation = new Map(floors.map((floor) => [floor.level, floor.elevation]))
  return {
    floorHeight: height,
    floors: floors.map((floor) => ({ ...floor, elevation: floor.level * height })),
    rooms: rooms.map((room) => {
      const level = room.floorLevel ?? 0
      const above = room.position.y - (elevation.get(level) ?? level * floorHeight)
      const base = above - room.size.h / 2
      const full = Math.abs(base) < 0.01 && Math.abs(room.size.h - floorHeight) < FULL_HEIGHT_SLACK_M
      return {
        ...room,
        position: { ...room.position, y: level * height + (full ? height / 2 : above) },
        ...(full ? { size: { ...room.size, h: height } } : {}),
      }
    }),
  }
}
