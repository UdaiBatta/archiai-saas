import { BETA_PLAN } from '../../constants/plans'
import { panelClass } from './FeatureBento'

/** The one plan there is during the beta. */
export function PricingCard({ onStart }: { onStart: () => void }) {
  return (
    <div className={`mx-auto w-full max-w-2xl p-6 sm:p-8 ${panelClass}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-ember">{BETA_PLAN.name}</h3>
          <p className="mt-3 text-4xl font-black leading-none text-ink" style={{ fontStretch: '125%' }}>Free</p>
          <p className="mt-2 text-sm text-muted">{BETA_PLAN.tagline}. No card needed.</p>
        </div>
        <button
          type="button"
          onClick={onStart}
          className="rounded-full bg-ember px-6 py-2.5 text-sm font-bold text-graphite-950 shadow-[0_8px_28px_rgba(255,59,31,0.35)] transition-transform hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/50"
        >
          Start free
        </button>
      </div>
      <ul className="mt-6 grid gap-2 border-t border-ink/10 pt-6 sm:grid-cols-2">
        {BETA_PLAN.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-[13px] text-graphite-100">
            <span aria-hidden="true" className="text-ember">✓</span>
            {feature}
          </li>
        ))}
      </ul>
    </div>
  )
}
