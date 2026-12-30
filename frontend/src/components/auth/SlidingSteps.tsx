import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * One step at a time, side by side on a track that slides. The frame grows and
 * shrinks with the step on show. Steps off screen cannot be focused or read out.
 */
export function SlidingSteps({ step, children }: { step: number; children: ReactNode[] }) {
  const track = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()

  useLayoutEffect(() => {
    const panels = [...(track.current?.children ?? [])] as HTMLElement[]
    panels.forEach((panel, i) => panel.toggleAttribute('inert', i !== step))
    const panel = panels[step]
    if (!panel) return
    const measure = () => setHeight(panel.offsetHeight || undefined)
    measure()
    // preventScroll: the browser would otherwise jump the track to the field.
    if (step > 0) panel.querySelector<HTMLElement>('input:not([tabindex="-1"])')?.focus({ preventScroll: true })
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [step])

  return (
    // The margins leave room for the buttons' glow and focus rings, which would be cut off.
    <div className="-mx-8 -mb-8 overflow-clip transition-[height] duration-500 ease-[cubic-bezier(0.22,0.9,0.3,1)]" style={{ height }}>
      <div
        ref={track}
        className="flex items-start transition-transform duration-500 ease-[cubic-bezier(0.22,0.9,0.3,1)]"
        style={{ transform: `translateX(${-100 * step}%)` }}
      >
        {children.map((child, i) => (
          <div key={i} className={`w-full shrink-0 px-8 pb-10 pt-2 transition-opacity duration-300 ${i === step ? 'opacity-100' : 'opacity-0'}`}>
            {child}
          </div>
        ))}
      </div>
    </div>
  )
}
