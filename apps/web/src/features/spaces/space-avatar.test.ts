import { describe, expect, it } from 'vitest'
import type { ClaraSpace } from '@clara/api-contract'
import { spaceAvatarSource, spaceInitial } from './space-avatar'

function makeSpace(overrides: Partial<ClaraSpace> = {}): ClaraSpace {
  return {
    id: 'space-1',
    name: 'Clara',
    time: { created: 1, updated: 2, active: 3 },
    projects: [],
    ...overrides,
  }
}

describe('spaceAvatarSource', () => {
  it('prefers the custom image over a color and the discovered favicon', () => {
    expect(
      spaceAvatarSource(
        makeSpace({
          icon: {
            override: 'data:image/png;base64,override',
            color: 'pink',
            url: 'data:image/png;base64,favicon',
          },
        })
      )
    ).toEqual({ kind: 'image', src: 'data:image/png;base64,override' })
  })

  it('lets an explicit color hide the discovered favicon', () => {
    expect(
      spaceAvatarSource(
        makeSpace({
          icon: {
            color: 'mint',
            url: 'data:image/png;base64,favicon',
          },
        })
      )
    ).toEqual({ kind: 'color', color: 'mint' })
  })

  it('uses the discovered favicon when there is no custom image or color', () => {
    expect(
      spaceAvatarSource(makeSpace({ icon: { url: 'data:image/png;base64,favicon' } }))
    ).toEqual({
      kind: 'image',
      src: 'data:image/png;base64,favicon',
    })
  })

  it('ignores unknown color keys and image sources that cannot be rendered', () => {
    expect(
      spaceAvatarSource(
        makeSpace({
          icon: {
            color: 'chartreuse',
            override: 'javascript:alert(1)',
            url: 'file:///tmp/icon.png',
          },
        })
      )
    ).toEqual({ kind: 'default' })
  })

  it('treats empty strings as absent', () => {
    expect(spaceAvatarSource(makeSpace({ icon: { override: '', color: '', url: '' } }))).toEqual({
      kind: 'default',
    })
  })
})

describe('spaceInitial', () => {
  it('uses the first character of the space label', () => {
    expect(spaceInitial(makeSpace({ name: 'clara' }))).toBe('C')
    expect(
      spaceInitial(
        makeSpace({
          name: undefined,
          projects: [
            {
              id: 'space-1',
              spaceID: 'space-1',
              canonical: '/tmp/website',
              time: { created: 1, updated: 2, active: 3 },
              locations: [
                {
                  id: 'location-1',
                  projectID: 'project-1',
                  harnessID: 'harness-1',
                  harnessKind: 'test',
                  harnessLabel: 'Test harness',
                  online: true,
                  directory: '/tmp/website',
                  canonical: '/tmp/website',
                  harnessProjectIDs: ['harness-project-1'],
                  linked: true,
                },
              ],
            },
          ],
        })
      )
    ).toBe('W')
  })
})
