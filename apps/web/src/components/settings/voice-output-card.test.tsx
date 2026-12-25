import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VoiceOutputCard } from './voice-output-card'

describe('VoiceOutputCard outside desktop', () => {
  it('explains that voice output is only available in the desktop app', () => {
    const html = renderToStaticMarkup(<VoiceOutputCard />)

    expect(html).toContain('id="setting-voice-output"')
    expect(html).toContain('Voice output')
    expect(html).toContain('not available on this device')
    expect(html).toContain('desktop app')
    expect(html).not.toContain('Use voice output')
    expect(html).not.toContain('Preview voice')
  })
})
