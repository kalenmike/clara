import { render } from 'ink-testing-library'
import { describe, expect, it } from 'vitest'
import { COLORS } from '../theme.ts'
import { Composer, composerRuleColor } from './Composer.tsx'

function plain(frame: string | undefined): string {
  return (frame ?? '').replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
}

function renderComposer(props: Parameters<typeof Composer>[0]): string {
  const instance = render(<Composer {...props} />)
  const output = plain(instance.lastFrame())
  instance.unmount()
  return output
}

const base = {
  width: 40,
  busy: false,
  paletteOpen: false,
} as const

describe('Composer', () => {
  it('renders the prompt, text, and block cursor', () => {
    const output = renderComposer({ ...base, value: 'hello', cursor: 5 })
    expect(output).toContain('›')
    expect(output).toContain('hello')
    expect(output).toContain('▌')
  })

  it('places the cursor in the middle of the text', () => {
    const output = renderComposer({ ...base, value: 'abc', cursor: 1 })
    expect(output).toContain('a▌bc')
  })

  it('shows a placeholder with command and mention hints when empty', () => {
    const output = renderComposer({ ...base, value: '', cursor: 0, width: 80 })
    expect(output).toContain('▌')
    expect(output).toContain('Write a message…')
    expect(output).toContain('/ commands')
    expect(output).toContain('@ mentions')
  })

  it('accepts a custom placeholder', () => {
    const output = renderComposer({
      ...base,
      value: '',
      cursor: 0,
      placeholder: 'Ask Clara',
    })
    expect(output).toContain('Ask Clara')
  })

  it('truncates the placeholder instead of wrapping on a narrow terminal', () => {
    const output = renderComposer({ ...base, value: '', cursor: 0, width: 24 })
    const rows = output.split('\n').filter((line) => line.length > 0)

    expect(output).toContain('…')
    expect(rows).toHaveLength(2)
  })

  it('windows long input around the cursor', () => {
    const value = Array.from({ length: 10 }, (_, index) => `line${index}`).join('\n')
    const output = renderComposer({ ...base, value, cursor: value.length })
    expect(output).toContain('line9')
    expect(output).not.toContain('line0')
  })

  it('caps the visible input at six wrapped lines', () => {
    const output = renderComposer({ ...base, value: 'x'.repeat(200), cursor: 200, width: 20 })
    const rows = output.split('\n').filter((line) => line.length > 0)
    expect(rows.length).toBeLessThanOrEqual(7)
  })
})

describe('composerRuleColor', () => {
  it('uses the logo blue while the agent is busy', () => {
    expect(composerRuleColor(true, false)).toBe(COLORS.brandTo)
    expect(composerRuleColor(true, true)).toBe(COLORS.brandTo)
  })

  it('uses the brand violet for the palette and faint at rest', () => {
    expect(composerRuleColor(false, true)).toBe(COLORS.brand)
    expect(composerRuleColor(false, false)).toBe(COLORS.faint)
  })
})
