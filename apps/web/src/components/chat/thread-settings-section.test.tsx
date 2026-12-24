import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraAgent } from '@clara/api-contract'
import { ThreadSettingsControls } from '@/components/chat/thread-settings-section'

type Props = ComponentProps<typeof ThreadSettingsControls>

function render(overrides: Partial<Props> = {}) {
  return renderToStaticMarkup(
    <ThreadSettingsControls
      status="ready"
      groupLabel="Permission mode"
      modes={[]}
      primary={[]}
      delegated={[]}
      variants={[]}
      selectedAgent={undefined}
      selectedModeID={undefined}
      selectedVariant="default"
      refreshing={false}
      onRefresh={() => {}}
      onSelectAgent={() => {}}
      onSelectMode={() => {}}
      onSelectVariant={() => {}}
      {...overrides}
    />
  )
}

const agent = (id: string) => ({ id, name: id, description: '' }) as ClaraAgent

describe('ThreadSettingsControls', () => {
  it('renders nothing when the harness and model have no settings', () => {
    expect(render()).toBe('')
  })

  it('marks the selected variant', () => {
    const html = render({
      variants: [{ id: 'default' }, { id: 'high' }] as Props['variants'],
      selectedVariant: 'high',
    })
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html).toMatch(/aria-pressed="true"[^>]*>high</)
  })

  it('uses the harness name for modes and shows the current one', () => {
    const html = render({
      modes: [
        { id: 'plan', kind: 'plan', label: 'Plan' },
        { id: 'auto', kind: 'act', label: 'Act' },
      ],
      selectedModeID: 'auto',
    })
    expect(html).toContain('aria-label="Permission mode"')
    expect(html).toContain('>Act</span>')
  })

  it('falls back to agents when the harness reports no modes', () => {
    const html = render({ primary: [agent('build')], selectedAgent: 'build' })
    expect(html).toContain('aria-label="Agent"')
    expect(html).toContain('>build</span>')
  })

  it('counts subagents and offers a retry after a failure', () => {
    const html = render({ status: 'error', delegated: [agent('explore'), agent('review')] })
    expect(html).toContain('2 subagents')
    expect(html).toContain('Could not load agents')
    expect(html).toContain('Retry')
  })
})
