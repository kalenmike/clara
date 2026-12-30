import { describe, expect, it } from 'vitest'
import { readInlineFile } from '../src/inline-file.ts'

const encode = (value: string | Uint8Array) => Buffer.from(value).toString('base64')

describe('readInlineFile', () => {
  it('ignores URIs that carry no data', () => {
    expect(readInlineFile('file:///tmp/shot.png')).toBeUndefined()
    expect(readInlineFile('/tmp/shot.png')).toBeUndefined()
  })

  it('takes the type from the URL', () => {
    expect(readInlineFile('data:image/png;base64,AAAA')).toEqual({
      kind: 'image',
      mime: 'image/png',
      data: 'AAAA',
    })
    expect(readInlineFile('data:application/pdf;base64,AAAA')).toMatchObject({ kind: 'pdf' })
  })

  it('decodes text whatever type the browser reported', () => {
    for (const type of ['text/plain;charset=utf-8', 'application/octet-stream', 'image/svg+xml']) {
      expect(readInlineFile(`data:${type};base64,${encode('héllo')}`)).toMatchObject({
        kind: 'text',
        text: 'héllo',
      })
    }
  })

  it('reports other content as binary without returning it', () => {
    const bytes = encode(new Uint8Array([0x50, 0x4b, 0, 0xff]))
    expect(readInlineFile(`data:application/zip;base64,${bytes}`)).toEqual({
      kind: 'binary',
      mime: 'application/zip',
    })
    expect(readInlineFile('data:')).toMatchObject({ kind: 'binary' })
  })
})
