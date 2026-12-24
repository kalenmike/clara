import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ClaraAgent } from '@clara/api-contract'
import { ModelSettingsPanel } from '@/components/chat/model-settings-panel'

type Props = ComponentProps<typeof ModelSettingsPanel>

function render(overrides: Partial<Props> = {}) {
  return renderToStaticMarkup(
    <ModelSettingsPanel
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
const pressed = (html: string) =>
  [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>(.*?)<\/button>/g)].map((match) =>
    match[1]!.replace(/<[^>]+>/g, '')
  )

describe('ModelSettingsPanel', () => {
  it('says so when the harness and model have no settings', () => {
    expect(render()).toContain('no extra settings')
  })

  it('marks the selected mode and variant', () => {
    const html = render({
      modes: [
        { id: 'plan', kind: 'plan', label: 'Plan' },
        { id: 'auto', kind: 'act', label: 'Act' },
      ],
      selectedModeID: 'auto',
      variants: [{ id: 'default' }, { id: 'high' }] as Props['variants'],
      selectedVariant: 'high',
    })
    expect(html).toContain('aria-label="Permission mode"')
    expect(pressed(html)).toEqual(['Act', 'high'])
  })

  it('falls back to agents when the harness reports no modes', () => {
    const html = render({ primary: [agent('build')], selectedAgent: 'build' })
    expect(html).toContain('aria-label="Agent"')
    expect(pressed(html)).toEqual(['build'])
  })

  it('counts subagents and offers a retry after a failure', () => {
    const html = render({ status: 'error', delegated: [agent('explore'), agent('review')] })
    expect(html).toContain('2 subagents')
    expect(html).toContain('Could not load agents')
    expect(html).toContain('Retry')
  })
})
