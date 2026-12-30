import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'

import { authService } from '../../services/auth.service'
import SignInPage from './index'

vi.mock('../../services/auth.service', () => ({ authService: { options: vi.fn(), login: vi.fn(), register: vi.fn() } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authService.options).mockResolvedValue({ google_client_id: null })
})

function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]} useTransitions={false}>
      <Routes>
        <Route path="/login" element={<SignInPage />} />
        <Route path="/register" element={<SignInPage />} />
        <Route path="/projects" element={<p>projects page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return userEvent.setup()
}

const session = { access_token: 'a', refresh_token: 'r', token_type: 'bearer', user: { id: 'u1', name: 'Asha', email: 'asha@example.com', created_at: '' } }

it('goes email, then password, then the projects', async () => {
  vi.mocked(authService.login).mockResolvedValue(session)
  const user = show('/login')
  await user.click(screen.getByRole('button', { name: 'Continue with email' }))
  expect(screen.getByLabelText('Email')).toHaveFocus()

  await user.type(screen.getByLabelText('Email'), 'asha{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('full email address')
  await user.type(screen.getByLabelText('Email'), '@example.com{Enter}')
  expect(screen.getByLabelText('Password')).toHaveFocus()
  await user.type(screen.getByLabelText('Password'), 'password123{Enter}')

  expect(authService.login).toHaveBeenCalledWith({ email: 'asha@example.com', password: 'password123' })
  expect(await screen.findByText('projects page')).toBeInTheDocument()
})

it('keeps the typed email when switching to a new account, and Back returns to it', async () => {
  vi.mocked(authService.register).mockRejectedValue({ response: { data: { error: 'Email already registered' } } })
  const user = show('/login')
  await user.click(screen.getByRole('button', { name: 'Continue with email' }))
  await user.type(screen.getByLabelText('Email'), 'asha@example.com{Enter}')
  await user.click(screen.getByRole('link', { name: 'Create an account' }))

  expect(screen.getByText('New account for')).toHaveTextContent('asha@example.com')
  await user.type(screen.getByLabelText('Name'), 'Asha')
  await user.type(screen.getByLabelText('Password'), 'password123')
  await user.click(screen.getByRole('button', { name: 'Create account' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Email already registered')

  const backs = screen.getAllByRole('button', { name: 'Back' })
  await user.click(backs[backs.length - 1])
  await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus())
  expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com')
})
