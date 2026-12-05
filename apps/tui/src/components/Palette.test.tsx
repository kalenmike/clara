import { render } from 'ink-testing-library'
import { describe, expect, it } from 'vitest'
import type { PickerItem } from '../types.ts'
import { Palette } from './Palette.tsx'

function plain(frame: string | undefined): string {
  return (frame ?? '').replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
}

function renderPalette(props: Parameters<typeof Palette>[0]): string {
  const instance = render(<Palette {...props} />)
  const output = plain(instance.lastFrame())
  instance.unmount()
  return output
}

describe('Palette', () => {
  it('renders a title, rows, descriptions, badges, and group headers', () => {
    const items: PickerItem[] = [
      {
        id: 'spaces',
        label: '/spaces',
        description: 'Switch Spaces',
        group: 'Clara',
        badge: 'clara',
      },
      {
        id: 'build',
        label: '/build',
        description: 'Build it',
        group: 'opencode',
        badge: 'opencode',
      },
    ]
    const output = renderPalette({ title: 'Commands', items, activeIndex: 1, width: 48 })
    expect(output).toContain('Commands')
    expect(output).toContain('Clara')
    expect(output).toContain('/spaces')
    expect(output).toContain('Switch Spaces')
    expect(output).toContain('clara')
    expect(output).toContain('opencode')
    expect(output).toContain('/build')
  })

  it('shows the empty text when there are no items', () => {
    const output = renderPalette({
      title: 'Mentions',
      items: [],
      activeIndex: 0,
      width: 40,
      emptyText: 'No matches',
    })
    expect(output).toContain('Mentions')
    expect(output).toContain('No matches')
  })

  it('windows a long list around the active item', () => {
    const items: PickerItem[] = Array.from({ length: 20 }, (_, index) => ({
      id: `row-${index}`,
      label: `row-${index}`,
    }))
    const output = renderPalette({ title: 'Rows', items, activeIndex: 15, width: 40 })
    expect(output).toContain('row-15')
    expect(output).not.toContain('row-00')
  })

  it('truncates at narrow widths', () => {
    const items: PickerItem[] = [
      { id: 'long', label: '/a-very-long-command', description: 'A long description' },
    ]
    const output = renderPalette({ title: 'Commands', items, activeIndex: 0, width: 12 })
    expect(output).toContain('…')
  })
})
