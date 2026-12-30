import { useEffect, useState } from 'react'

/** A typed plot dimension: shows the size, takes a new one on Enter or blur. */
export function PlotSizeInput({ label, value, readOnly, onCommit }: { label: string; value: number; readOnly: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const next = Number(draft)
    if (Number.isFinite(next) && next > 0 && next !== value) onCommit(next)
    else setDraft(String(value))
  }
  return (
    <label className="flex items-center gap-1 whitespace-nowrap rounded-md border border-ink/15 bg-graphite-800/90 px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-md backdrop-blur">
      <span className="text-muted-light">{label}</span>
      <input
        aria-label={`Plot ${label === 'W' ? 'width' : 'depth'} in metres`}
        type="number"
        min={1}
        max={200}
        step={0.1}
        value={draft}
        readOnly={readOnly}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
          if (event.key === 'Escape') setDraft(String(value))
        }}
        className="w-14 bg-transparent text-right tabular-nums outline-none [appearance:textfield]"
      />
      <span className="text-muted-light">m</span>
    </label>
  )
}
