import { Suspense, lazy } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'

import { ErrorBoundary } from './components/ui/ErrorBoundary'
import { PageMessage } from './components/ui/PageMessage'
import { useAuthStore } from './store/authStore'

// Each page is its own download, so signing in does not wait for the editor.
const ProjectsPage = lazy(() => import('./pages/Projects'))
const NewProjectPage = lazy(() => import('./pages/NewProject'))
const ProjectPage = lazy(() => import('./pages/Project'))
const Landing = lazy(() => import('./pages/Landing'))
const SignIn = lazy(() => import('./pages/SignIn'))
const PricingPage = lazy(() => import('./pages/Pricing'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const SharedProjectPage = lazy(() => import('./pages/SharedProject'))
const WorkspacePage = lazy(() => import('./pages/Workspace'))
const WorkspacesPage = lazy(() => import('./pages/Workspaces'))

function ProtectedRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace />
}

function PublicOnlyRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return isAuthenticated ? <Navigate to="/projects" replace /> : <Outlet />
}

const failed = (
  <PageMessage alert>
    <p className="text-ink">This page did not load.</p>
    <p className="mt-1">Check your connection, then try again. Saved work is safe.</p>
    <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-graphite-950 hover:bg-accent-bright">Try again</button>
  </PageMessage>
)

export default function App() {
  return (
    // The editor keeps ?view= and its own view state in step, so the address must
    // update in the same render, not in a later transition.
    <BrowserRouter useTransitions={false}>
      <ErrorBoundary fallback={failed}>
      <Suspense fallback={<PageMessage>Loading…</PageMessage>}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/share/:token" element={<SharedProjectPage />} />
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<SignIn />} />
          <Route path="/register" element={<SignIn />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/new" element={<NewProjectPage />} />
          {/* Old links and bookmarks. */}
          <Route path="/dashboard" element={<Navigate to="/projects" replace />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/workspaces" element={<WorkspacesPage />} />
          <Route path="/workspaces/:id" element={<WorkspacePage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
