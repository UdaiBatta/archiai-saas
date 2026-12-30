import { useEffect, useMemo, useRef } from 'react'

import { validateAndSyncMvpLayout } from '../services/mvp.service'
import {
  canvasObjectsToLayoutPlan,
  edgesFromLayout,
  replaceDerivedCanvasObjects,
} from '../services/mvpLayoutAdapter'
import { useCanvasStore, type Room } from '../store/canvasStore'
import { isEngineWall } from '../store/componentRegistry'
import type { Connection, Facing, PlanZoneSpan, RequirementsSpec } from '../types/contracts'

const DEFAULT_DEBOUNCE_MS = 300

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRequirements(value: unknown): RequirementsSpec | null {
  if (!isRecord(value)) return null
  if (typeof value.building_type !== 'string' || typeof value.floors !== 'number') return null
  if (!Array.isArray(value.rooms) || !Array.isArray(value.adjacency)) return null
  if (!Array.isArray(value.avoid_adjacency) || !Array.isArray(value.missing_info)) return null
  if (!isRecord(value.plot)) return null
  return value as unknown as RequirementsSpec
}

/** Two rooms a wall stands between, order-free; null for outer walls. */
function pairOf(wall: Room | undefined): string | null {
  const pair = wall?.betweenRooms ?? wall?.separates
  return Array.isArray(pair) && pair.length === 2 ? [...pair].map(String).sort().join('|') : null
}

/** A rebuilt wall on the same line as `wall`, overlapping its middle. */
function sameLineWall(wall: Room, after: Room[]): string | null {
  const alongX = wall.size.w >= wall.size.d
  const match = after.find((o) => {
    if (!isEngineWall(o) || (o.size.w >= o.size.d) !== alongX) return false
    const [at, mid, half] = alongX ? [o.position.z, o.position.x, o.size.w / 2] : [o.position.x, o.position.z, o.size.d / 2]
    const [wallAt, wallMid] = alongX ? [wall.position.z, wall.position.x] : [wall.position.x, wall.position.z]
    return Math.abs(at - wallAt) < 0.15 && Math.abs(mid - wallMid) <= half
  })
  return match?.id ?? null
}

/**
 * Keep the selection across a rebuild. Derived doors can come back with new
 * ids; a selected door is followed to the door between the same two rooms,
 * a selected wall to the wall now on the same line.
 */
export function followSelection(before: Room[], after: Room[], selectedId: string | null): string | null {
  if (!selectedId || after.some((object) => object.id === selectedId)) return selectedId
  const door = before.find((object) => object.id === selectedId)
  if (door && isEngineWall(door)) return sameLineWall(door, after)
  if (door?.objectType !== 'door') return null
  const pair = pairOf(before.find((object) => object.id === door.hostWallId))
  if (!pair) return null
  const wallIds = new Set(after.filter((object) => object.objectType === 'wall' && pairOf(object) === pair).map((wall) => wall.id))
  return after.find((object) => object.objectType === 'door' && wallIds.has(String(object.hostWallId)))?.id ?? null
}

function parseConnections(value: unknown): Connection[] {
  return Array.isArray(value) ? (value as Connection[]) : []
}

function geometryFingerprint(
  objects: ReturnType<typeof useCanvasStore.getState>['rooms'],
  connections: unknown = [],
  footprint: unknown = null,
) {
  return JSON.stringify([
    connections,
    footprint,
    objects
      .filter((object) => ['room', 'wall', 'door'].includes(object.objectType))
      .map((object) => [
        object.id,
        object.label,
        object.objectType,
        object.roomType,
        object.hostWallId,
        object.position.x,
        object.position.z,
        object.size.w,
        object.size.d,
        object.rotation.y,
        object.polygonVertices,
      ])
      .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
  ])
}

interface UseMvpQualityValidationOptions {
  debounceMs?: number
}

/** Debounced full scoring for manual edits to canonical single-floor plans. */
export function useMvpQualityValidation({
  debounceMs = DEFAULT_DEBOUNCE_MS,
}: UseMvpQualityValidationOptions = {}) {
  const objects = useCanvasStore((state) => state.rooms)
  const floors = useCanvasStore((state) => state.floors)
  const pipeline = useCanvasStore((state) => state.layoutMetadata.pipeline)
  const requirementsValue = useCanvasStore(
    (state) => state.layoutMetadata.mvpRequirements,
  )
  const includeVastu = useCanvasStore(
    (state) => state.layoutMetadata.mvpVastuEnabled === true,
  )
  const building = useCanvasStore((state) => state.layoutMetadata.mvpFootprint) as PlanZoneSpan | undefined
  const connectionsValue = useCanvasStore((state) => state.layoutMetadata.mvpConnections)
  const hasEdges = useCanvasStore((state) => Array.isArray(state.layoutMetadata.mvpEdges))
  const connections = useMemo(() => parseConnections(connectionsValue), [connectionsValue])
  // The plot is part of the plan: resizing it re-checks the layout too.
  const plot = floors[0]?.footprint
  const fingerprint = useMemo(
    () => geometryFingerprint(objects, connections, plot),
    [objects, connections, plot],
  )
  const previousFingerprint = useRef<string | null>(null)
  const requestSequence = useRef(0)
  const checkFailed = useCanvasStore((state) => state.planCheckFailed)
  const checkHadFailed = useRef(false)

  useEffect(() => {
    const requirements = parseRequirements(requirementsValue)
    // Every storey shares the footprint and objects carry their floor, so
    // multi-storey plans are validated (and their walls rebuilt) too.
    const floor = floors[0] ?? null
    const footprint = floor?.footprint
    const facing = requirements?.facing

    if (
      pipeline !== 'mvp' ||
      requirements === null ||
      footprint === undefined ||
      (facing != null && !['north', 'south', 'east', 'west'].includes(facing))
    ) {
      previousFingerprint.current = null
      return
    }

    if (previousFingerprint.current === null) {
      // A freshly generated plan is already in sync. One saved without edge
      // data (older saves) is not: re-derive now, not on the first edit, or
      // the access graph reads it as a house with no doors.
      // Walls saved before they carried `derived: 'engine'` are re-derived
      // too, or they could not be deleted/moved as wall lines.
      const wallsTagged = objects.every((object) => object.objectType !== 'wall' || object.derived === 'engine')
      if (hasEdges && wallsTagged) {
        previousFingerprint.current = fingerprint
        return
      }
    } else if (previousFingerprint.current === fingerprint) {
      // The user asked for the failed check again; anything else is up to date.
      const retry = checkHadFailed.current && !checkFailed
      checkHadFailed.current = checkFailed
      if (!retry) return
      previousFingerprint.current = '' // stays due even if a re-render cancels this timer
    }

    const requestId = ++requestSequence.current
    let cancelled = false
    const timeoutId = window.setTimeout(() => {
      // Mark this geometry as validated only once the request is sent: an
      // unrelated re-render during the debounce cancels the timer, and the
      // rerun must schedule it again rather than think it already ran.
      previousFingerprint.current = fingerprint
      const plan = canvasObjectsToLayoutPlan(
        objects,
        footprint,
        (facing ?? 'east') as Facing,
        connections,
        building,
        useCanvasStore.getState().floorHeight,
      )
      void validateAndSyncMvpLayout(plan, { requirements, includeVastu })
        .then(({ layout, quality }) => {
          if (cancelled || requestId !== requestSequence.current) return
          checkHadFailed.current = false
          useCanvasStore.setState((state) => {
            // A newer edit may land before React runs this effect's cleanup.
            // Never paint derived geometry from an older room snapshot.
            if (
              geometryFingerprint(state.rooms, parseConnections(state.layoutMetadata.mvpConnections), state.floors[0]?.footprint)
              !== fingerprint
            ) return state

            const rooms = replaceDerivedCanvasObjects(state.rooms, {
              ...layout,
              // It may have changed while the server was checking.
              floor_height_m: state.floorHeight,
            })
            // The server drops connections whose rooms no longer touch.
            const syncedConnections = layout.connections ?? []
            // The wall/door replacement changes the fingerprint. Advance the
            // baseline now so derived-state repaint does not enqueue a second
            // validation request.
            previousFingerprint.current = geometryFingerprint(rooms, syncedConnections, state.floors[0]?.footprint)
            return {
              rooms,
              planCheckFailed: false,
              selectedId: followSelection(state.rooms, rooms, state.selectedId),
              // Quality and rebuilt walls/doors are derived state: preserve
              // edit history, activity, and the current dirty/save status.
              layoutMetadata: {
                ...state.layoutMetadata,
                mvpQuality: quality,
                mvpEdges: edgesFromLayout(layout),
                mvpConnections: syncedConnections,
              },
            }
          })
        })
        .catch(() => {
          // Keep the last report, but say it no longer describes this plan.
          if (!cancelled && requestId === requestSequence.current) useCanvasStore.setState({ planCheckFailed: true })
        })
    }, debounceMs)

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [building, checkFailed, connections, debounceMs, fingerprint, floors, hasEdges, includeVastu, objects, pipeline, requirementsValue])
}
