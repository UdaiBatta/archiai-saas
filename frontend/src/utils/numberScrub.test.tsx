import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { installNumberScrub, scrubbed } from './numberScrub'

beforeAll(() => installNumberScrub())

const Field = ({ onValue }: { onValue: (value: string) => void }) => {
  const [value, setValue] = useState('12')
  return <input aria-label="Width" type="number" min={1} max={20} step={0.5} value={value} onChange={(e) => { setValue(e.target.value); onValue(e.target.value) }} />
}
const drag = (input: HTMLElement, dx: number, end = 'pointerUp' as 'pointerUp' | 'pointerCancel') => {
  fireEvent.pointerDown(input, { button: 0, clientX: 100 })
  fireEvent.pointerMove(input, { clientX: 100 + dx / 2 })
  fireEvent.pointerMove(input, { clientX: 100 + dx })
  fireEvent[end](input, { clientX: 100 + dx })
}

describe('dragging a number field', () => {
  it('steps, speeds up, and stays inside the limits', () => {
    const field = { min: '1', max: '20', step: '0.1' }
    expect(scrubbed(field, 12, 50)).toBe(13)
    expect(scrubbed(field, 12, -50)).toBe(11)
    expect(scrubbed(field, 12, 5, 10)).toBe(13)
    expect(scrubbed(field, 12, 5000)).toBe(20)
    expect(scrubbed(field, 12, -5000)).toBe(1)
  })

  it('reports one change, on release', () => {
    const onValue = vi.fn()
    render(<Field onValue={onValue} />)
    const input = screen.getByLabelText('Width') as HTMLInputElement
    drag(input, 40)
    expect(onValue.mock.calls).toEqual([['16']])
    expect(input.value).toBe('16')
  })

  it('a click focuses to type; a cancelled drag changes nothing', () => {
    const onValue = vi.fn()
    render(<Field onValue={onValue} />)
    const input = screen.getByLabelText('Width') as HTMLInputElement
    drag(input, 40, 'pointerCancel')
    expect(input.value).toBe('12')
    drag(input, 1)
    expect(document.activeElement).toBe(input)
    expect(onValue).not.toHaveBeenCalled()
  })
})
