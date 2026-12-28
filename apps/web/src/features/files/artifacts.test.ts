import { describe, expect, it } from 'vitest'
import { artifactFolder, artifactKind, completeArtifactBytes, decodeBase64 } from './artifacts'

describe('artifacts', () => {
  it('sorts types by what Clara can do with them', () => {
    expect(artifactKind({ mime: 'text/markdown' })).toBe('text')
    expect(artifactKind({ mime: 'image/svg+xml' })).toBe('text')
    expect(artifactKind({ mime: 'image/png' })).toBe('image')
    expect(artifactKind({ mime: 'application/pdf' })).toBe('download')
    expect(artifactKind({ mime: 'application/octet-stream' })).toBe('unknown')
  })

  it('shortens the home directory in a folder', () => {
    expect(artifactFolder('/home/me/.claude/plans/a.md')).toBe('~/.claude/plans')
    expect(artifactFolder('/Users/me/a.md')).toBe('~')
    expect(artifactFolder('C:\\Users\\me\\out\\a.md')).toBe('~/out')
    expect(artifactFolder('/tmp/shots/a.png')).toBe('/tmp/shots')
    expect(artifactFolder('/a.png')).toBe('/')
  })

  it('decodes bytes above ASCII', () => {
    expect([...decodeBase64('iVAA/w==')]).toEqual([0x89, 0x50, 0, 0xff])
  })

  it('uses a complete read as the download bytes', () => {
    const base = { id: 'a1', name: 'a', path: '/tmp/a', mime: 'image/png', size: 3, modified: 1 }
    expect([
      ...(completeArtifactBytes({
        ...base,
        encoding: 'base64',
        content: 'AQID',
        truncated: false,
      }) ?? []),
    ]).toEqual([1, 2, 3])
    expect([
      ...(completeArtifactBytes({
        ...base,
        mime: 'text/plain',
        encoding: 'utf8',
        content: 'hé',
        truncated: false,
      }) ?? []),
    ]).toEqual([0x68, 0xc3, 0xa9])
    expect(
      completeArtifactBytes({
        ...base,
        encoding: 'base64',
        content: '',
        truncated: true,
      })
    ).toBeUndefined()
  })
})
