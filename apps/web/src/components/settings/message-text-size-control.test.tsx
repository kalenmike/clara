import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { saveMessageTextSize } from '@/features/chat/message-text-size'
import { MessageTextSizeControl } from './message-text-size-control'

afterEach(() => saveMessageTextSize('default'))

describe('MessageTextSizeControl', () => {
  it('opens centered on the default size with word-only labels', () => {
    const html = renderToStaticMarkup(<MessageTextSizeControl />)

    expect(html).toContain('id="setting-message-text-size"')
    expect(html).toContain('Message text size')
    expect(html).toContain('>Smaller</span>')
    expect(html).toContain('>Default</span>')
    expect(html).toContain('>Larger</span>')
    expect(html).toContain('aria-valuemin="0"')
    expect(html).toContain('aria-valuemax="4"')
    expect(html).toContain('aria-label="Message text size: Default"')
    expect(html).not.toContain('100%')
  })

  it('shows the saved size at its slider position', () => {
    saveMessageTextSize('large')
    const html = renderToStaticMarkup(<MessageTextSizeControl />)

    expect(html).toContain('>Large</span>')
    expect(html).toContain('aria-label="Message text size: Large"')
    expect(html).toContain('right:25%')
  })
})
