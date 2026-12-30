import type { ReactNode } from 'react'

/** A whole page that only says something: loading, or what went wrong and what to do. */
export function PageMessage({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface p-6">
      <div role={alert ? 'alert' : 'status'} className="max-w-sm text-center text-sm text-muted motion-safe:animate-fade-in">{children}</div>
    </main>
  )
}
