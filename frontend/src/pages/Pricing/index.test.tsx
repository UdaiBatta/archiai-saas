import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'

import PricingPage from './index'

it('offers the free beta only, and starts it by sending you to sign-up', async () => {
  render(
    <MemoryRouter initialEntries={['/pricing']}>
      <Routes>
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/register" element={<p>sign-up page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  expect(screen.getByText(/free during the beta/)).toBeInTheDocument()
  expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument()

  await userEvent.setup().click(screen.getByRole('button', { name: 'Start free' }))
  expect(screen.getByText('sign-up page')).toBeInTheDocument()
})
