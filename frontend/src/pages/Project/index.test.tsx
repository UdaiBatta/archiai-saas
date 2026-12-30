import { describe, it, expect, beforeEach, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import ProjectPage from './index'
import api from '../../services/api'
import { useCanvasStore, INITIAL_ROOMS, DEFAULT_FLOOR, DEFAULT_FLOOR_HEIGHT } from '../../store/canvasStore'

vi.mock('../../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { name: 'Tester', email: 'tester@example.com' },
    logOut: vi.fn(),
  }),
}))

vi.mock('../../utils/graphics', () => ({ graphicsLevel: () => 'good' }))
vi.mock('../../components/canvas/Canvas3D', () => ({ Canvas3D: () => null }))
vi.mock('../../components/canvas/Inspector', () => ({
  InspectorProperties: ({ room }: { room: { label: string } }) => (
    <div data-testid="inspector-properties">{room.label}</div>
  ),
}))

vi.mock('../../services/project.service', () => ({
  default: {
    get: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    duplicate: vi.fn(),
    versions: vi.fn().mockResolvedValue([]),
    activity: vi.fn().mockResolvedValue([]),
  },
}))

import projectService from '../../services/project.service'

const PROJECT_FIXTURE = {
  id: 'p1',
  user_id: 'u1',
  title: 'Test Project',
  description: null,
  thumbnail_url: null,
  created_at: '2026-05-28T00:00:00Z',
  updated_at: '2026-05-28T00:00:00Z',
}

const SAVED_DESIGN_FIXTURE = {
  version: '1.0',
  designId: 'd1',
  designVersionId: 'v1',
  metadata: { prompt: 'starter', building_type: 'apartment', room_count: 1 },
  building: { floorHeight: 3.2 },
  floors: [
    {
      id: 'floor_0',
      name: 'Ground Floor',
      level: 0,
      elevation: 0,
      rooms: [
        {
          ...INITIAL_ROOMS[0],
          floorId: 'floor_0',
          floorLevel: 0,
        },
      ],
    },
  ],
  rooms: [
    {
      ...INITIAL_ROOMS[0],
      floorId: 'floor_0',
      floorLevel: 0,
    },
  ],
}

const DRAFT_FIXTURE = {
  ...SAVED_DESIGN_FIXTURE,
  id: 'draft-v1',
  designVersionId: 'draft-v1',
  projectId: 'p1',
  versionNumber: 2,
  versionType: 'auto_draft',
  changeSummary: 'Auto-saved draft',
  createdAt: '2026-05-30T10:00:00.000Z',
  floors: [
    {
      id: 'floor_0',
      name: 'Ground Floor',
      level: 0,
      elevation: 0,
      rooms: [
        {
          ...INITIAL_ROOMS[0],
          label: 'Recovered Living Room',
          floorId: 'floor_0',
          floorLevel: 0,
          position: { ...INITIAL_ROOMS[0].position, x: 4 },
        },
      ],
    },
  ],
  rooms: [
    {
      ...INITIAL_ROOMS[0],
      label: 'Recovered Living Room',
      floorId: 'floor_0',
      floorLevel: 0,
      position: { ...INITIAL_ROOMS[0].position, x: 4 },
    },
  ],
}

function renderProjectPage() {
  return render(
    <MemoryRouter useTransitions={false} initialEntries={['/projects/p1']}>
      <Routes>
        <Route path="/projects/:id" element={<ProjectPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.mocked(api.get).mockReset()
  vi.mocked(api.post).mockReset()
  vi.mocked(api.put).mockReset()
  vi.mocked(projectService.get).mockReset()
  vi.mocked(projectService.versions).mockResolvedValue([])
  vi.mocked(projectService.activity).mockResolvedValue([])
  useCanvasStore.setState({
    rooms: INITIAL_ROOMS.map((r) => ({
      ...r,
      floorId: DEFAULT_FLOOR.id,
      floorLevel: DEFAULT_FLOOR.level,
      position: { ...r.position },
      size: { ...r.size },
      rotation: { ...r.rotation },
    })),
    floors: [DEFAULT_FLOOR],
    selectedFloor: 0,
    viewMode: '3d',
    floorHeight: DEFAULT_FLOOR_HEIGHT,
    designId: null,
    designVersionId: null,
    layoutMetadata: {},
    selectedId: null,
    snapToGrid: false,
    gridSize: 1,
    saveStatus: 'saved',
    lastSavedAt: null,
    hasUnsavedChanges: false,
    lastDraftSavedAt: null,
    draftStatus: 'idle',
    draftError: null,
    recoveredDraftAvailable: false,
    latestDraftVersionId: null,
    activityLog: [],
  })
  vi.mocked(projectService.get).mockResolvedValue(PROJECT_FIXTURE)
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/api/design/project/p1/latest') {
      const err: any = new Error('not found')
      err.response = { status: 404 }
      throw err
    }
    if (url.includes('/draft')) {
      const err: any = new Error('not found')
      err.response = { status: 404 }
      throw err
    }
    throw new Error('unexpected GET ' + url)
  })
})

describe('ProjectPage canvas views', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: SAVED_DESIGN_FIXTURE }
      throw Object.assign(new Error('not found'), { response: { status: 404 } })
    })
  })
  it('renames the project from the title, with the form below the bar', async () => {
    vi.mocked(projectService.update).mockResolvedValue({ ...PROJECT_FIXTURE, title: 'Villa, east plot' } as never)
    renderProjectPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Test Project/ }))

    const name = screen.getByRole('textbox', { name: 'Project name' })
    expect(name).toHaveValue('Test Project')
    await user.clear(name)
    await user.type(name, 'Villa, east plot{Enter}')

    expect(projectService.update).toHaveBeenCalledWith('p1', expect.objectContaining({ title: 'Villa, east plot' }))
    expect(await screen.findByRole('button', { name: /Villa, east plot/ })).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: 'Project details' })).not.toBeInTheDocument()
  })

  it('keeps the brief out of the way once a plan exists, and reopens it from Edit', async () => {
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })
    expect(screen.queryByLabelText('Layout prompt')).not.toBeInTheDocument()

    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit brief…' }))
    // Starts from the brief this plan was made from.
    expect(screen.getByLabelText('Layout prompt')).toHaveValue('starter')
    expect(screen.queryByRole('button', { name: 'Rooms & details' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Back to plan' }))
    expect(screen.queryByLabelText('Layout prompt')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rooms & details' })).toBeInTheDocument()
  })

  it('enters the model stage and returns without losing geometry or undo history', async () => {
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })
    act(() => useCanvasStore.getState().updateRoom(INITIAL_ROOMS[0].id, { label: 'Revised living room' }))
    const before = useCanvasStore.getState().serializeLayout()
    const history = useCanvasStore.getState().past
    await user.click(screen.getByRole('button', { name: 'Furniture & details →' }))
    expect(screen.getByText('Model & furniture')).toBeInTheDocument()
    expect(screen.queryByLabelText('Layout prompt')).not.toBeInTheDocument()
    expect(useCanvasStore.getState().serializeLayout()).toEqual(before)
    await user.click(screen.getByRole('button', { name: '+ Add furniture' }))
    expect(useCanvasStore.getState().placementMode).toBe('furniture')
    await user.click(screen.getByRole('button', { name: '← Back to layout' }))
    expect(useCanvasStore.getState().viewMode).toBe('floor_plan')
    expect(useCanvasStore.getState().placementMode).toBeNull()
    expect(useCanvasStore.getState().serializeLayout()).toEqual(before)
    expect(useCanvasStore.getState().past).toEqual(history)
    expect(useCanvasStore.getState().hasUnsavedChanges).toBe(true)
  })

  it('reviews actual session edits rather than only server activity', async () => {
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })
    act(() => useCanvasStore.getState().updateRoom(INITIAL_ROOMS[0].id, { label: 'Lounge' }))
    await user.click(screen.getByRole('button', { name: /Review & refine/ }))
    expect(screen.getByRole('list', { name: 'Session changes' })).toHaveTextContent('Lounge')
    expect(projectService.activity).not.toHaveBeenCalled()
  })

  it('opens the 2D Plan view as the 3D Top view, not a separate SVG editor', async () => {
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })

    await user.click(screen.getByRole('menuitem', { name: 'View' }))
    await user.click(await screen.findByRole('menuitemradio', { name: '2D Plan' }))

    expect(screen.queryByRole('application', { name: 'Editable floor plan' })).not.toBeInTheDocument()
    expect(useCanvasStore.getState().viewMode).toBe('floor_plan')
  })

  it('renders the zoning and room graph lenses from the same layout state', async () => {
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })

    act(() => useCanvasStore.getState().setViewMode('zoning'))
    expect(screen.getByRole('application', { name: 'Zoning view' })).toBeInTheDocument()
    expect(screen.getByTestId('zone-legend')).toBeInTheDocument()

    const dock = screen.getByRole('navigation', { name: 'Editor dock' })
    expect(within(dock).getByRole('button', { name: 'Zoning' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(dock).getByRole('button', { name: 'Room Graph' }))
    expect(useCanvasStore.getState().viewMode).toBe('graph')
    expect(
      screen.getByRole('application', { name: 'Room access graph' }),
    ).toBeInTheDocument()

    await user.click(within(dock).getByRole('button', { name: 'Top plan' }))
    expect(useCanvasStore.getState().viewMode).toBe('floor_plan')
  })

  it('preserves the selected object when switching between editor views', async () => {
    renderProjectPage()
    const user = userEvent.setup()

    await screen.findByRole('button', { name: 'Rooms & details' })
    const roomId = 'seed-room'
    useCanvasStore.setState({
      rooms: [
        {
          id: roomId,
          label: 'Seed Room',
          objectType: 'room',
          roomType: 'living_room',
          floorId: DEFAULT_FLOOR.id,
          floorLevel: DEFAULT_FLOOR.level,
          position: { x: 0, y: 1.5, z: 0 },
          size: { w: 4, h: 3, d: 4 },
          rotation: { x: 0, y: 0, z: 0 },
          color: '#5F6E88',
        },
      ],
    })
    useCanvasStore.getState().selectRoom(roomId)

    act(() => useCanvasStore.getState().setViewMode('zoning'))
    expect(useCanvasStore.getState().selectedId).toBe(roomId)

    await user.click(screen.getByRole('button', { name: 'Perspective' }))
    expect(useCanvasStore.getState().viewMode).toBe('3d')
    expect(useCanvasStore.getState().selectedId).toBe(roomId)
    expect(useCanvasStore.getState().rooms.length).toBeGreaterThan(0)
  })

  it('keeps program information in the sidebar instead of floating over the plan', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: SAVED_DESIGN_FIXTURE }
      if (url.includes('/draft')) {
        const err: any = new Error('not found')
        err.response = { status: 404 }
        throw err
      }
      throw new Error('unexpected GET ' + url)
    })
    useCanvasStore.setState({ viewMode: 'floor_plan', selectedId: null })
    renderProjectPage()

    expect(await screen.findByRole('complementary', { name: 'Workspace details' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search rooms')).toBeInTheDocument()
    expect(screen.queryByText('Space program')).not.toBeInTheDocument()
    act(() => useCanvasStore.getState().selectRoom(INITIAL_ROOMS[0].id))

    expect(screen.getByTestId('inspector-properties')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /All rooms/ })).toBeInTheDocument()
  })
})

describe('ProjectPage generation flow', () => {
  const reviewFixture = {
    requirements: { building_type: 'school', floors: 1, rooms: [{ type: 'study', count: 4 }], adjacency: [], avoid_adjacency: [], plot: { width_m: 20, depth_m: 20 }, facing: 'east', missing_info: [] },
    route: 'generate', questions: [], optional_missing: [], understood_summary: ['4 studies'],
  }

  it('keeps extra room requirements with every clarification answer', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({ data: { ...reviewFixture, route: 'vague', questions: ['How many rooms?'] } }).mockResolvedValueOnce({ data: reviewFixture })
    renderProjectPage()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Layout prompt'), 'a small school')
    await user.click(screen.getByRole('button', { name: 'Review brief' }))
    await user.type(await screen.findByLabelText('Answer 1'), 'five')
    await user.type(screen.getByLabelText('Additional requirements'), 'and a library')
    await user.click(screen.getByRole('button', { name: 'Re-check brief' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
    expect(vi.mocked(api.post).mock.calls[1]).toEqual(['/api/extract', { prompt: 'a small school\n\nAdditional details:\nHow many rooms?\nAnswer: five\nAdditional requirements: and a library' }, { signal: expect.any(AbortSignal) }])
  })

  it('cancels generation and ignores a late response without loading its rooms', async () => {
    let finish!: (value: unknown) => void
    vi.mocked(api.post).mockResolvedValueOnce({ data: reviewFixture }).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    renderProjectPage()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Layout prompt'), 'a school with four classrooms')
    await user.click(screen.getByRole('button', { name: 'Review brief' }))
    await user.click(await screen.findByRole('button', { name: 'Generate layout' }))
    const signal = vi.mocked(api.post).mock.calls[1][2]?.signal as AbortSignal
    await user.click(screen.getByRole('button', { name: 'Cancel generation' }))
    expect(signal.aborted).toBe(true)
    await act(async () => finish({ data: SAVED_DESIGN_FIXTURE }))
    expect(useCanvasStore.getState().rooms).toEqual([])
    expect(screen.getByRole('dialog', { name: 'Review design brief' })).toBeInTheDocument()
  })
  it('shows only the brief stage until a layout exists', async () => {
    renderProjectPage()

    await screen.findByLabelText('Layout prompt')
    expect(screen.queryByRole('tab', { name: 'Refine' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rooms & details' })).not.toBeInTheDocument()
  })

  it('reads a brief from /projects/new back for review on arrival', async () => {
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === '/api/extract') {
        return {
          data: {
            requirements: {
              building_type: 'apartment', floors: 1, rooms: [{ type: 'bedroom', count: 1 }],
              adjacency: [], avoid_adjacency: [], plot: { width_m: null, depth_m: null }, facing: null, missing_info: [],
            },
            route: 'generate', questions: [], optional_missing: [],
            understood_summary: ['Building: Apartment', '1 floor', '1 bedroom'],
          },
        }
      }
      throw new Error('unexpected POST ' + url)
    })
    render(
      <MemoryRouter useTransitions={false} initialEntries={[{ pathname: '/projects/p1', state: { initialPrompt: 'apartment with a bedroom', review: true } }]}>
        <Routes>
          <Route path="/projects/:id" element={<ProjectPage />} />
        </Routes>
      </MemoryRouter>,
    )

    // Straight to review: nothing is generated until the user confirms.
    expect(await screen.findByRole('button', { name: 'Generate layout' })).toBeInTheDocument()
    expect(api.post).toHaveBeenCalledWith('/api/extract', expect.objectContaining({ prompt: 'apartment with a bedroom' }), expect.anything())
    expect(api.post).not.toHaveBeenCalledWith('/api/generate', expect.anything(), expect.anything())
  })

  it('sends reviewed overrides to canonical multi-floor generation', async () => {
    const extracted = {
      requirements: {
        building_type: 'apartment',
        floors: 1,
        rooms: [{ type: 'bedroom', count: 1 }],
        adjacency: [],
        avoid_adjacency: [],
        plot: { width_m: null, depth_m: null },
        facing: null,
        missing_info: [],
      },
      route: 'generate',
      questions: [],
      optional_missing: [],
      understood_summary: ['Building: Apartment', '1 floor', '1 bedroom'],
    }
    const generated = {
      requirements: {
        ...extracted.requirements,
        floors: 2,
        plot: { width_m: 10, depth_m: null },
        facing: 'north',
      },
      layout: {
        plot: { width_m: 10, depth_m: 12, facing: 'north' },
        rooms: [],
        walls: [],
        doors: [],
      },
      quality: { valid: true, score: 100, hard_violations: [], warnings: [] },
      defaults_applied: [],
      designId: 'd1',
      designVersionId: 'v1',
    }
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === '/api/extract') return { data: extracted }
      if (url === '/api/generate') return { data: generated }
      throw new Error('unexpected POST ' + url)
    })

    renderProjectPage()
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Plot settings' }))
    await user.type(screen.getByLabelText(/Plot width/), '10')
    await user.type(screen.getByLabelText(/Floors/), '2')
    await user.selectOptions(screen.getByLabelText('Entry faces'), 'N')
    await user.type(screen.getByLabelText('Layout prompt'), 'studio apartment')
    await user.click(screen.getByRole('button', { name: 'Review brief' }))
    expect(await screen.findByText('2 floors')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Generate layout' }))

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/api/generate',
        {
          requirements: {
            ...extracted.requirements,
            floors: 2,
            plot: { width_m: 10, depth_m: null },
            facing: 'north',
          },
          useDefaults: false,
          prompt: 'studio apartment',
          projectId: 'p1',
        },
        { signal: expect.any(AbortSignal) },
      ),
    )
  })

  it('shows the option gallery after generating and lets the user pick an alternative', async () => {
    const extracted = {
      requirements: {
        building_type: 'house',
        floors: 1,
        rooms: [{ type: 'study', count: 1 }],
        adjacency: [],
        avoid_adjacency: [],
        plot: { width_m: 9, depth_m: 12 },
        facing: 'east',
        missing_info: [],
      },
      route: 'generate',
      questions: [],
      optional_missing: [],
      understood_summary: ['Building: House', '1 floor', '1 study'],
    }
    const winner = {
      requirements: extracted.requirements,
      layout: {
        plot: { width_m: 9, depth_m: 12, facing: 'east' },
        rooms: [{ id: 'study-1', type: 'study', label: 'Study', x: 0, y: 0, w: 9, h: 12, rotation: 0 }],
        walls: [],
        doors: [],
      },
      quality: { valid: true, score: 90, hard_violations: [], warnings: [] },
      defaults_applied: [],
      designId: 'd1',
      designVersionId: 'v1',
      alternatives: [
        {
          version: '1.0',
          metadata: { prompt: 'apartment', building_type: 'apartment', room_count: 1, placementEngine: 'bsp' },
          building: { floorHeight: 3.2 },
          floors: [
            {
              id: 'floor_0',
              name: 'Ground',
              level: 0,
              elevation: 0,
              rooms: [
                {
                  id: 'alt-room-1',
                  label: 'Bedroom',
                  objectType: 'room',
                  position: { x: 0, y: 1.5, z: 0 },
                  size: { w: 4, h: 3, d: 4 },
                  rotation: { x: 0, y: 0, z: 0 },
                  color: '#f472b6',
                },
              ],
            },
          ],
          rooms: [
            {
              id: 'alt-room-1',
              label: 'Bedroom',
              objectType: 'room',
              position: { x: 0, y: 1.5, z: 0 },
              size: { w: 4, h: 3, d: 4 },
              rotation: { x: 0, y: 0, z: 0 },
              color: '#f472b6',
            },
          ],
          insights: { score: 84, reasons: [], warnings: [], appliedRules: [] },
        },
      ],
    }
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === '/api/extract') return { data: extracted }
      if (url === '/api/generate') return { data: winner }
      throw new Error('unexpected POST ' + url)
    })

    renderProjectPage()
    const user = userEvent.setup()

    await user.type(await screen.findByLabelText('Layout prompt'), 'apartment with bedroom')
    await user.click(screen.getByRole('button', { name: 'Review brief' }))
    await user.click(await screen.findByRole('button', { name: 'Generate layout' }))

    expect(useCanvasStore.getState().viewMode).toBe('floor_plan')
    await user.click(await screen.findByRole('menuitem', { name: 'Plan' }))
    ;(await screen.findByRole('menuitem', { name: 'Layout options' })).focus()
    await user.keyboard('{ArrowRight}')
    await user.click(await screen.findByRole('menuitemradio', { name: 'Option 2' }))

    expect(useCanvasStore.getState().rooms.map((room) => room.label)).toEqual(['Bedroom'])
    expect(useCanvasStore.getState().saveStatus).toBe('unsaved')
    expect(useCanvasStore.getState().designId).toBe('d1')
  })

  it('reviews and loads a canonical single-floor MVP response', async () => {
    const requirements = {
      building_type: 'house',
      floors: 1,
      rooms: [{ type: 'bedroom', count: 1 }],
      adjacency: [],
      avoid_adjacency: [],
      plot: { width_m: null, depth_m: null },
      facing: null,
      missing_info: ['plot_size', 'facing', 'bathroom_count'],
    }
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === '/api/extract') {
        return {
          data: {
            requirements,
            route: 'generate',
            questions: [],
            optional_missing: ['What plot size should I use?'],
            understood_summary: ['Building: House', '1 floor', '1 bedroom'],
          },
        }
      }
      if (url === '/api/generate') {
        return {
          data: {
            requirements: {
              ...requirements,
              plot: { width_m: 9, depth_m: 12 },
              facing: 'east',
              rooms: [
                { type: 'bedroom', count: 1 },
                { type: 'bathroom', count: 1 },
              ],
            },
            layout: {
              plot: { width_m: 9, depth_m: 12, facing: 'east' },
              rooms: [
                {
                  id: 'mvp-room-1',
                  type: 'bedroom',
                  label: 'Bedroom',
                  x: 0,
                  y: 0,
                  w: 9,
                  h: 12,
                  rotation: 0,
                },
              ],
              walls: [],
              doors: [],
            },
            quality: { valid: true, score: 92, hard_violations: [], warnings: [] },
            defaults_applied: ['9x12 m plot', 'east facing', '1 bathroom'],
            designId: 'mvp-design-1',
            designVersionId: 'mvp-version-1',
          },
        }
      }
      throw new Error('unexpected POST ' + url)
    })

    renderProjectPage()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Layout prompt'), 'one bedroom house')
    await user.click(screen.getByRole('button', { name: 'Review brief' }))
    expect(await screen.findByText('Your brief, understood.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Generate with defaults' }))

    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        '/api/generate',
        {
          requirements,
          useDefaults: true,
          projectId: 'p1',
          prompt: 'one bedroom house',
        },
        { signal: expect.any(AbortSignal) },
      ),
    )
    expect(useCanvasStore.getState().rooms[0]).toMatchObject({
      id: 'mvp-room-1',
      label: 'Bedroom',
      objectType: 'room',
    })
    expect(useCanvasStore.getState().designId).toBe('mvp-design-1')
    expect(await screen.findByText(/Assumed: 9x12 m plot/)).toBeInTheDocument()
  })
})

describe('ProjectPage history drawer', () => {
  it('opens the version history drawer when the History button is clicked', async () => {
    renderProjectPage()
    const user = userEvent.setup()

    await user.click(await screen.findByRole('menuitem', { name: 'Plan' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Version history' }))

    expect(screen.getByRole('dialog', { name: 'Version history' })).toBeInTheDocument()
  })

  it('closes the version history drawer when the close button is clicked', async () => {
    renderProjectPage()
    const user = userEvent.setup()

    await user.click(await screen.findByRole('menuitem', { name: 'Plan' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Version history' }))

    const closeButton = screen.getByRole('button', { name: 'Close history' })
    await userEvent.click(closeButton)

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Version history' })).not.toBeInTheDocument()
    )
  })

  it('opens the activity drawer when the Activity button is clicked', async () => {
    renderProjectPage()
    const user = userEvent.setup()

    await user.click(await screen.findByRole('menuitem', { name: 'Plan' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Activity' }))

    expect(screen.getByRole('dialog', { name: 'Project activity' })).toBeInTheDocument()
  })
})

describe('ProjectPage autosave on load', () => {
  it('does not appear when no draft exists', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: SAVED_DESIGN_FIXTURE }
      if (url === '/api/design/d1/draft') {
        const err: any = new Error('not found')
        err.response = { status: 404 }
        throw err
      }
      throw new Error('unexpected URL ' + url)
    })

    renderProjectPage()

    await screen.findByText('Test Project')
    await waitFor(() =>
      expect(
        screen.queryByText('Unsaved draft found. You can recover your last auto-saved changes.'),
      ).not.toBeInTheDocument(),
    )
  })

  it('opens on the newer autosave, shown as auto-saved, without a recover prompt', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: SAVED_DESIGN_FIXTURE }
      if (url === '/api/design/d1/draft') return { data: DRAFT_FIXTURE }
      throw new Error('unexpected URL ' + url)
    })

    renderProjectPage()

    await waitFor(() => {
      const state = useCanvasStore.getState()
      expect(state.rooms[0].label).toBe('Recovered Living Room')
      expect(state.draftStatus).toBe('saved')
      expect(state.saveStatus).toBe('unsaved')
      expect(state.latestDraftVersionId).toBe('draft-v1')
    })
    expect(api.put).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Recover draft' })).not.toBeInTheDocument()
    expect((await screen.findAllByText(/^Auto-saved/)).length).toBeGreaterThan(0)
  })

  it('handles a no-draft 404 silently without showing a fatal page error', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: SAVED_DESIGN_FIXTURE }
      if (url === '/api/design/d1/draft') {
        const err: any = new Error('not found')
        err.response = { status: 404 }
        throw err
      }
      throw new Error('unexpected URL ' + url)
    })

    renderProjectPage()

    expect(await screen.findByText('Test Project')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recover draft' })).not.toBeInTheDocument()
    expect(screen.queryByText('Failed to load project')).not.toBeInTheDocument()
  })
})

describe('ProjectPage saving and loading', () => {
  const design = (label = 'Living Room') => ({ ...SAVED_DESIGN_FIXTURE, revision: 4, floors: [{ ...SAVED_DESIGN_FIXTURE.floors[0], rooms: [{ ...SAVED_DESIGN_FIXTURE.rooms[0], label }] }] })
  const serve = (latest: () => unknown) =>
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/api/design/project/p1/latest') return { data: await latest() }
      throw Object.assign(new Error('not found'), { response: { status: 404 } })
    })
  const labels = () => useCanvasStore.getState().rooms.map((room) => room.label)

  it('a named save keeps the undo steps and an edit made while it was running', async () => {
    serve(() => design())
    let finish!: (value: unknown) => void
    vi.mocked(api.put).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }) as never)
    renderProjectPage()
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Rooms & details' })
    act(() => useCanvasStore.getState().updateRoom('room-1', { label: 'Before save' }))
    await user.click(screen.getByRole('button', { name: 'Unsaved' }))
    await user.click(screen.getByRole('button', { name: 'Save Layout' }))
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1))
    act(() => useCanvasStore.getState().updateRoom('room-1', { label: 'During save' }))
    await act(async () => finish({ data: { ...design('Before save'), designVersionId: 'v2', revision: 5 } }))

    expect(labels()).toEqual(['During save'])
    expect(useCanvasStore.getState()).toMatchObject({ designRevision: 5, designVersionId: 'v2', hasUnsavedChanges: true })
    expect(useCanvasStore.getState().past).toHaveLength(2)
  })

  it('a failed load never shows the previous project, and can be tried again', async () => {
    useCanvasStore.setState({ designId: 'other-project-design' })
    let fail = true
    serve(() => {
      if (fail) throw Object.assign(new Error('down'), { response: { status: 503 } })
      return design('Loaded at last')
    })
    renderProjectPage()
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(useCanvasStore.getState()).toMatchObject({ designId: null, rooms: [] })
    fail = false
    await userEvent.setup().click(retry)
    await screen.findByRole('button', { name: 'Rooms & details' })
    expect(labels()).toEqual(['Loaded at last'])
  })
})
