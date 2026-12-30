import { useEffect, useRef, useState } from 'react'

import { useAuth } from '../../hooks/useAuth'
import { getApiErrorMessage } from '../../services/apiError'
import { authService } from '../../services/auth.service'

interface GoogleIdentity {
  initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void
}
const googleIdentity = () => (window as { google?: { accounts?: { id?: GoogleIdentity } } }).google?.accounts?.id

/** Google's own sign-in script, loaded once, only on the pages that offer it. */
let script: Promise<void> | undefined
const loadScript = () => (script ??= new Promise<void>((resolve, reject) => {
  const tag = document.createElement('script')
  tag.src = 'https://accounts.google.com/gsi/client'
  tag.async = true
  tag.onload = () => resolve()
  tag.onerror = () => {
    script = undefined
    tag.remove()
    reject(new Error('Google sign-in script did not load'))
  }
  document.head.append(tag)
}))

/**
 * "Continue with Google" (creates the account on first use). Shows nothing
 * when the server has no Google client ID or Google cannot be reached: the
 * email way in below it always works.
 */
export function GoogleSignIn({ onReady }: { onReady?: () => void }) {
  const { logInWithGoogle } = useAuth()
  const buttonRef = useRef<HTMLDivElement>(null)
  const signIn = useRef(logInWithGoogle)
  signIn.current = logInWithGoogle
  const ready = useRef(onReady)
  ready.current = onReady
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      const { google_client_id: clientId } = await authService.options()
      if (!clientId || !active) return
      await loadScript()
      const google = googleIdentity()
      if (!active || !google || !buttonRef.current) return
      google.initialize({
        client_id: clientId,
        callback: ({ credential }) => {
          setError('')
          signIn.current(credential).catch((err) => setError(getApiErrorMessage(err, 'Google sign-in failed. Please try again.')))
        },
      })
      google.renderButton(buttonRef.current, {
        theme: 'outline', shape: 'pill', size: 'large', text: 'continue_with',
        width: Math.min(400, buttonRef.current.clientWidth || 320), // Google's own limit
      })
      ready.current?.()
    })().catch(() => {})
    return () => { active = false }
  }, [])

  return (
    // Google's button is a light frame of its own; without this its corners show white.
    <div>
      <div ref={buttonRef} className="flex justify-center [color-scheme:light]" />
      {error && <p role="alert" className="mt-3 text-sm text-danger motion-safe:animate-slide-down">{error}</p>}
    </div>
  )
}
