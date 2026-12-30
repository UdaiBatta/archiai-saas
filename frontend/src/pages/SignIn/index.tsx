import { useState, type FormEvent } from 'react'
import { ArrowLeft, Mail } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { PixelSkyline, PlanMark } from '../../components/auth/AuthScene'
import { GoogleSignIn } from '../../components/auth/GoogleSignIn'
import { SlidingSteps } from '../../components/auth/SlidingSteps'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { useAuth } from '../../hooks/useAuth'
import { getApiErrorMessage } from '../../services/apiError'

const linkClass = 'font-medium text-ink underline-offset-4 hover:underline'

/**
 * Sign in (/login) and create an account (/register): the same three steps,
 * how, email, password. The step lives in the browser history, so Back slides
 * back instead of leaving, and switching between the two keeps what was typed.
 */
export default function SignInPage() {
  const { logIn, register } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const creating = location.pathname === '/register'
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [google, setGoogle] = useState(false)

  // After a reload the step is remembered but the typed email is not.
  const asked = (location.state as { step?: number } | null)?.step ?? 0
  const step = email.trim() ? asked : Math.min(asked, 1)

  const goTo = (next: number) => {
    setError(null)
    navigate(location.pathname, { state: { step: next } })
  }

  const submitEmail = (event: FormEvent) => {
    event.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a full email address, like name@example.com')
    goTo(2)
  }

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (creating && !name.trim()) return setError('Enter your name')
    if (!password) return setError('Enter your password')
    if (creating && password.length < 8) return setError('Use at least 8 characters for the password')
    setError(null)
    setLoading(true)
    try {
      if (creating) await register({ name: name.trim(), email: email.trim(), password })
      else await logIn({ email: email.trim(), password })
    } catch (err) {
      setError(getApiErrorMessage(err, creating ? 'Could not create the account. Please try again.' : 'Wrong email or password.'))
      setLoading(false)
    }
  }

  const problem = error && <p key={error} role="alert" className="text-sm text-danger motion-safe:animate-slide-down">{error}</p>
  const back = (
    <button type="button" onClick={() => navigate(-1)} className="group inline-flex items-center gap-1.5 self-start rounded text-sm text-muted hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
      <ArrowLeft size={15} aria-hidden="true" className="transition-transform group-hover:-translate-x-1" />Back
    </button>
  )

  return (
    <main className="relative isolate flex min-h-screen flex-col items-center justify-center overflow-hidden bg-surface px-4 pb-52 pt-12">
      <PixelSkyline step={step} />
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center motion-safe:animate-fade-up">
          <PlanMark step={step} />
          <Link to="/" className="mt-4 rounded text-2xl font-black tracking-tight text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" style={{ fontStretch: '125%' }}>
            ARCHI<span className="text-accent">·</span>AI
          </Link>
          <h1 key={String(creating)} className="mt-2 text-sm text-muted motion-safe:animate-fade-up">
            {creating ? 'Create your free account' : 'Sign in to your projects'}
          </h1>
        </div>

        <div className="motion-safe:animate-fade-up" style={{ animationDelay: '120ms' }}>
          <SlidingSteps step={step}>
            {[
              <div key="how" className="flex flex-col gap-3">
                <GoogleSignIn onReady={() => setGoogle(true)} />
                <Button type="button" variant={google ? 'secondary' : 'primary'} onClick={() => goTo(1)} className="w-full">
                  <Mail size={16} aria-hidden="true" />Continue with email
                </Button>
              </div>,
              <form key="email" noValidate onSubmit={submitEmail} className="flex flex-col gap-4">
                {back}
                <Input label="Email" type="email" autoComplete="username" value={email} onChange={(e) => { setEmail(e.target.value); setError(null) }} />
                {step === 1 && problem}
                <Button type="submit" className="w-full">Continue</Button>
              </form>,
              <form key="password" noValidate onSubmit={submitPassword} className="flex flex-col gap-4">
                {back}
                <p className="truncate text-sm text-muted">{creating ? 'New account for' : 'Signing in as'} <span className="text-ink">{email}</span></p>
                {/* So password managers know whose password this is. */}
                <input type="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />
                {creating && (
                  <div className="motion-safe:animate-slide-down">
                    <Input label="Name" autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setError(null) }} />
                  </div>
                )}
                <Input
                  label="Password"
                  type="password"
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  value={password}
                  hint={creating ? 'At least 8 characters.' : undefined}
                  onChange={(e) => { setPassword(e.target.value); setError(null) }}
                />
                {step === 2 && problem}
                <Button type="submit" loading={loading} className="w-full">{creating ? 'Create account' : 'Sign in'}</Button>
              </form>,
            ]}
          </SlidingSteps>
        </div>

        <p className="relative mt-6 text-center text-sm text-muted">
          {creating ? 'Already have an account?' : 'New here?'}{' '}
          <Link to={creating ? '/login' : '/register'} replace state={{ step: asked }} onClick={() => setError(null)} className={linkClass}>
            {creating ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </div>
    </main>
  )
}
