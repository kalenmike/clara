import { render } from 'ink-testing-library'
import { describe, expect, it } from 'vitest'
import type { PickerItem, PickerState } from '../types.ts'
import { PickerPane } from './PickerPane.tsx'

function plain(frame: string | undefined): string {
  return (frame ?? '').replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
}

function renderPicker(state: PickerState, width = 48, maxRows?: number): string {
  const instance = render(
    <PickerPane state={state} width={width} {...(maxRows === undefined ? {} : { maxRows })} />
  )
  const output = plain(instance.lastFrame())
  instance.unmount()
  return output
}

const items: PickerItem[] = [
  { id: 'alpha', label: 'Alpha', description: 'First Space', accent: 'question' },
  { id: 'beta', label: 'Beta', description: 'Second Space', accent: 'running' },
  { id: 'gamma', label: 'Gamma' },
]

describe('PickerPane', () => {
  it('renders the title, rows, and a selected marker', () => {
    const output = renderPicker({
      kind: 'spaces',
      title: 'Spaces',
      items,
      index: 1,
      selected: ['alpha'],
    })
    expect(output).toContain('Spaces')
    expect(output).toContain('Alpha')
    expect(output).toContain('Beta')
    expect(output).toContain('Gamma')
    expect(output).toContain('First Space')
    expect(output).toContain('✓')
    expect(output).toContain('●')
  })

  it('shows the empty text when the picker has no rows', () => {
    const output = renderPicker({
      kind: 'threads',
      title: 'Threads',
      items: [],
      index: 0,
      emptyText: 'No threads yet',
    })
    expect(output).toContain('Threads')
    expect(output).toContain('No threads yet')
  })

  it('windows long lists around the active row', () => {
    const many: PickerItem[] = Array.from({ length: 20 }, (_, index) => ({
      id: `row-${index}`,
      label: `row-${index}`,
    }))
    const output = renderPicker(
      { kind: 'threads', title: 'Threads', items: many, index: 15 },
      48,
      4
    )
    expect(output).toContain('row-15')
    expect(output).not.toContain('row-00')
    expect(output).toContain('(20)')
  })
})
