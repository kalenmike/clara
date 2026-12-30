import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PanelSnapshot } from '@clara/shared-types'
import { buildSetupState } from '../../lib/onboarding.ts'
import { GuideStep } from './guide-step.tsx'

function render(paired: boolean): string {
  const snapshot = {
    config: { pairingBaseUrl: { value: 'http://127.0.0.1:8080', source: 'default' } },
    relay: { configured: false, status: 'disabled' },
    harnesses: paired ? [{ id: 'one' }] : [],
    devices: paired ? [{ id: 'device' }] : [],
  } as unknown as PanelSnapshot
  return renderToStaticMarkup(
    <GuideStep snapshot={snapshot} setup={buildSetupState(snapshot, 'local')} showHeading={false} />
  )
}

describe('GuideStep', () => {
  it('claims setup is complete only when it is', () => {
    expect(render(true)).toContain('Setup complete')
    expect(render(false)).not.toContain('Setup complete')
  })

  it('explains each part either way', () => {
    for (const name of ['Hub', 'Harness', 'Adapter', 'Client', 'Relay']) {
      expect(render(false)).toContain(`>${name}</dt>`)
    }
  })
})
