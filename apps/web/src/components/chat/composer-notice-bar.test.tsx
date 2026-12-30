import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ComposerNoticeBar } from '@/components/chat/composer-notice-bar'

describe('ComposerNoticeBar', () => {
  it('keeps the notice band full width and centres its content in the thread column', () => {
    const html = renderToStaticMarkup(
      <ComposerNoticeBar icon={<span>!</span>}>
        <span>Notice text</span>
      </ComposerNoticeBar>
    )

    expect(html).toContain('shrink-0 border-b bg-amber-500/10 px-3 py-2 max-md:px-2')
    expect(html).toContain('mx-auto w-full max-w-3xl')
    expect(html.indexOf('mx-auto w-full max-w-3xl')).toBeLessThan(html.indexOf('Notice text'))
  })
})
