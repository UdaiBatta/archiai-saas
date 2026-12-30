import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { Sidebar } from '../../components/layout/Sidebar'
import { ProjectCard } from '../../components/projects/ProjectCard'
import { useAuth } from '../../hooks/useAuth'
import { getApiErrorMessage } from '../../services/apiError'
import projectService, { type Project } from '../../services/project.service'

const newProjectClass =
  'shrink-0 whitespace-nowrap rounded-full bg-accent px-5 py-2 text-sm font-bold text-graphite-950 shadow-[0_6px_24px_rgba(255,59,31,0.3)] transition-transform hover:-translate-y-px focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50'

function SkeletonCard() {
  return (
    <div className="animate-pulse overflow-hidden rounded-xl border border-ink/10 bg-graphite-800">
      <div className="h-36 w-full bg-graphite-750" />
      <div className="space-y-2 p-4">
        <div className="h-4 w-2/3 rounded bg-graphite-750" />
        <div className="h-3 w-1/2 rounded bg-graphite-750" />
      </div>
    </div>
  )
}

/**
 * Your projects: find one and reopen it, or start a new one. Writing a brief
 * happens on /projects/new only, so this page has no prompt box of its own.
 */
export default function ProjectsPage() {
  const navigate = useNavigate()
  const { logOut, user } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setLoading(true)
    setError(null)
    projectService
      .list()
      .then((data) => {
        if (!Array.isArray(data)) throw new Error('Invalid projects response')
        setProjects(data)
      })
      .catch((err) => setError(getApiErrorMessage(err, 'Failed to load projects')))
      .finally(() => setLoading(false))
  }, [attempt])

  const handleDuplicate = async (project: Project) => {
    setActionError(null)
    try {
      const copy = await projectService.duplicate(project.id)
      setProjects((prev) => [copy, ...prev])
    } catch (err) {
      setActionError(getApiErrorMessage(err, `Failed to duplicate ${project.title}`))
    }
  }

  const query = search.trim().toLowerCase()
  const visible = projects
    .filter((project) => project.title.toLowerCase().includes(query))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))

  return (
    <div className="flex h-screen bg-surface">
      <Sidebar
        userName={user?.name}
        userEmail={user?.email}
        onLogout={logOut}
        projectCount={loading ? undefined : projects.length}
      />

      <main className="motion-safe:animate-page-in min-w-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-3xl font-black uppercase leading-none tracking-tight text-ink" style={{ fontStretch: '125%' }}>Your projects</h1>
          <div className="flex items-center gap-2">
            {projects.length > 0 && (
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search projects"
                aria-label="Search projects"
                className="w-48 rounded-lg border border-ink/10 bg-graphite-800/70 px-3 py-2 text-sm text-ink placeholder:text-muted-light focus:outline-none focus:ring-2 focus:ring-ink/25 sm:w-64"
              />
            )}
            <Link to="/projects/new" className={newProjectClass}>New project</Link>
          </div>
        </div>

        {actionError && (
          <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">{actionError}</p>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
            <p>{error}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink/30">Try again</button>
          </div>
        ) : projects.length === 0 ? (
          <section className="mx-auto mt-16 max-w-md text-center">
            <h2 className="text-lg font-bold text-ink">Start your first project</h2>
            <p className="mt-2 text-sm text-muted">
              Give the plot’s size and the side the road is on. Then draw the rooms yourself, or describe the home
              and get a first plan to change.
            </p>
            <Link to="/projects/new" className={`mt-5 inline-block ${newProjectClass}`}>Start your first project</Link>
          </section>
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted-light">No projects match “{search}”.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((project, i) => (
              // One after another, but never a long wait for the last ones.
              <div key={project.id} className="motion-safe:animate-fade-up" style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
              <ProjectCard
                project={project}
                onClick={() => navigate(`/projects/${project.id}`)}
                onDuplicate={() => handleDuplicate(project)}
              />
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}
