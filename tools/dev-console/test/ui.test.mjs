import { describe, expect, it } from 'vitest'
import { splitUrlText } from '../public/ui.js'

describe('splitUrlText', () => {
  it('keeps URLs as single segments between plain text runs', () => {
    expect(splitUrlText('Open http://127.0.0.1:8792/v1 and https://example.test/path now')).toEqual(
      [
        { type: 'text', value: 'Open ' },
        { type: 'url', value: 'http://127.0.0.1:8792/v1' },
        { type: 'text', value: ' and ' },
        { type: 'url', value: 'https://example.test/path' },
        { type: 'text', value: ' now' },
      ]
    )
  })

  it('returns plain text unchanged when there is no URL', () => {
    expect(splitUrlText('plain output\n')).toEqual([{ type: 'text', value: 'plain output\n' }])
    expect(splitUrlText('')).toEqual([{ type: 'text', value: '' }])
  })
})
