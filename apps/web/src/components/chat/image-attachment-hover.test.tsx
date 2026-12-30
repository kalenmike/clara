import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@clara/ui/components/hover-card', () => ({
  HoverCard: ({ children }: { children: ReactNode }) => <div data-hover-card>{children}</div>,
  HoverCardTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  HoverCardContent: ({ children }: { children: ReactNode }) => (
    <div data-hover-card-content>{children}</div>
  ),
}))

import { ImageAttachmentHover } from './image-attachment-hover'

describe('ImageAttachmentHover', () => {
  it('shows the image and its name alongside the attachment chip', () => {
    const source = 'data:image/png;base64,AQID'
    const html = renderToStaticMarkup(
      <ImageAttachmentHover source={source} name="shot.png">
        <span>attachment chip</span>
      </ImageAttachmentHover>
    )

    expect(html).toContain('attachment chip')
    expect(html).toContain('data-hover-card-content')
    expect(html).toContain(`<img src="${source}" alt="shot.png"`)
    expect(html).toContain('>shot.png</span>')
  })

  it('leaves attachments without image data untouched', () => {
    const html = renderToStaticMarkup(
      <ImageAttachmentHover source={undefined} name="report.pdf">
        <span>attachment chip</span>
      </ImageAttachmentHover>
    )

    expect(html).toBe('<span>attachment chip</span>')
  })
})
