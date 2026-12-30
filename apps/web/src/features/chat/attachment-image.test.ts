import { describe, expect, it } from 'vitest'

import { messageFileImageSource, promptFileImageSource } from './attachment-image'

describe('attachment image sources', () => {
  it('previews embedded image attachments from the composer', () => {
    const image = 'data:image/png;base64,AQID'
    expect(promptFileImageSource({ uri: image })).toBe(image)
    expect(promptFileImageSource({ uri: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E' })).toBe(
      'data:image/svg+xml,%3Csvg%3E%3C/svg%3E'
    )
    expect(promptFileImageSource({ uri: 'data:application/pdf;base64,AQID' })).toBeUndefined()
    expect(promptFileImageSource({ uri: 'file:///tmp/chart.png' })).toBeUndefined()
  })

  it('previews image history attachments stored inline or as a data URI', () => {
    const inline = messageFileImageSource({
      data: 'AQID',
      mime: 'image/png',
      source: { type: 'inline' },
    })
    expect(inline).toBe('data:image/png;base64,AQID')

    const uri = 'data:image/jpeg;base64,AQID'
    expect(
      messageFileImageSource({
        data: '',
        mime: 'image/jpeg',
        source: { type: 'uri', uri },
      })
    ).toBe(uri)
  })

  it('leaves non-image and inaccessible file URIs without a preview', () => {
    expect(
      messageFileImageSource({
        data: 'AQID',
        mime: 'application/pdf',
        source: { type: 'inline' },
      })
    ).toBeUndefined()
    expect(
      messageFileImageSource({
        data: '',
        mime: 'image/png',
        source: { type: 'uri', uri: 'file:///tmp/chart.png' },
      })
    ).toBeUndefined()
    expect(
      messageFileImageSource({ data: '', mime: 'image/png', source: { type: 'inline' } })
    ).toBeUndefined()
  })
})
