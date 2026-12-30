import { act, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { authService } from '../../services/auth.service'
import { useAuthStore } from '../../store/authStore'
import { GoogleSignIn } from './GoogleSignIn'

vi.mock('../../services/auth.service', () => ({ authService: { options: vi.fn(), google: vi.fn() } }))

let callback: (response: { credential: string }) => void
const renderButton = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.setState({ user: null, isAuthenticated: false })
  // Google's script, without fetching it.
  vi.spyOn(document.head, 'append').mockImplementation((tag) => { queueMicrotask(() => (tag as HTMLScriptElement).onload?.(new Event('load'))) })
  Object.assign(window, { google: { accounts: { id: { initialize: (o: { callback: typeof callback }) => { callback = o.callback }, renderButton } } } })
})

const show = () => render(<MemoryRouter><GoogleSignIn /></MemoryRouter>)

it('stays hidden when the server has no Google client ID', async () => {
  vi.mocked(authService.options).mockResolvedValue({ google_client_id: null })
  show()
  await act(async () => {})
  expect(renderButton).not.toHaveBeenCalled()
})

it('signs in with the credential Google returns, and says why when refused', async () => {
  vi.mocked(authService.options).mockResolvedValue({ google_client_id: 'id' })
  show()
  await waitFor(() => expect(renderButton).toHaveBeenCalled())

  vi.mocked(authService.google).mockRejectedValueOnce({ response: { data: { error: 'Sign in with your password instead.' } } })
  await act(async () => callback({ credential: 'token' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in with your password instead.')

  const user = { id: 'u1', name: 'Asha', email: 'asha@gmail.com', has_password: false, created_at: '' }
  vi.mocked(authService.google).mockResolvedValueOnce({ access_token: 'a', refresh_token: 'r', token_type: 'bearer', user })
  await act(async () => callback({ credential: 'token' }))
  expect(useAuthStore.getState().user).toEqual(user)
})
