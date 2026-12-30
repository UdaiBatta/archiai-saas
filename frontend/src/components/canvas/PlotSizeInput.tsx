import { useEffect, useState } from 'react'

interface PlotSizeInputProps {
  label: string
  /** What it measures, for screen readers. */
  name: string
  value: number
  min?: number
  max?: number
  readOnly: boolean
  onCommit: (value: number) => void
}

/** A dimension on the drawing: shows the size, takes a new one on Enter or blur. */
export function PlotSizeInput({ label, name, value, min = 1, max = 200, readOnly, onCommit }: PlotSizeInputProps) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const next = Number(draft)
    if (Number.isFinite(next) && next > 0 && next !== value) onCommit(next)
    else setDraft(String(value))
  }
  return (
    <label
      // Its presses are its own: the 3D view under it would turn or deselect.
      onPointerDown={(event) => event.stopPropagation()}
      className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border border-ink/15 bg-graphite-800/95 px-2.5 font-mono text-xs text-ink shadow-md transition-colors focus-within:border-accent hover:border-ink/35"
    >
      <span className="text-[10px] text-muted">{label}</span>
      <input
        aria-label={name}
        type="number"
        min={min}
        max={max}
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
        // As wide as its number, so nothing floats in empty space.
        style={{ width: `${Math.max(2, draft.length) + 0.5}ch` }}
        className="bg-transparent text-right tabular-nums outline-none"
      />
      <span className="text-[10px] text-muted">m</span>
    </label>
  )
}
