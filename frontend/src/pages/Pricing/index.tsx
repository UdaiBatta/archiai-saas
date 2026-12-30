import { useNavigate } from 'react-router-dom'

import { PricingCard } from '../../components/website/PricingCard'
import { WebsiteFooter } from '../../components/website/WebsiteFooter'
import { WebsiteNavbar, useStartDesigningTarget } from '../../components/website/WebsiteNavbar'

export default function PricingPage() {
  const navigate = useNavigate()
  const startTarget = useStartDesigningTarget()

  return (
    <div className="min-h-screen bg-night text-ink">
      <WebsiteNavbar />
      <main className="motion-safe:animate-page-in mx-auto w-full max-w-6xl px-4 pb-20 pt-12 sm:px-6">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Pricing</h1>
          <p className="mt-3 text-sm text-muted sm:text-base">
            ArchiAI is free during the beta. We’ll tell you before that changes, and your projects stay yours.
          </p>
        </div>
        <PricingCard onStart={() => navigate(startTarget)} />
      </main>
      <WebsiteFooter />
    </div>
  )
}
