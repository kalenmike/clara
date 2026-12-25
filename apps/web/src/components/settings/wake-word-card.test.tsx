import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { WakeWordCard } from './wake-word-card'

describe('WakeWordCard outside desktop', () => {
  it('explains that wake word is only available in the desktop app', () => {
    const html = renderToStaticMarkup(<WakeWordCard />)

    expect(html).toContain('id="setting-wake-word"')
    expect(html).toContain('Wake word')
    expect(html).toContain('not available on this device')
    expect(html).toContain('desktop app')
    expect(html).not.toContain('Use wake word')
    expect(html).not.toContain('Wake model')
  })
})
