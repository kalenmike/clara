import { describe, expect, it } from 'vitest'
import {
  buildPaletteGroups,
  composerToken,
  insertPaletteItem,
  openedToken,
  removeToken,
  replaceTokenQuery,
} from '@/features/chat/composer-palette'

const catalog = {
  commands: [
    { name: 'init', description: 'Prepare a review file' },
    { name: 'review', description: 'Check the changes' },
    { name: 'test' },
  ],
  files: [{ path: 'src/app.ts' }],
  agents: [{ id: 'build', name: 'Builder' }],
  skills: [{ id: 'skill-1', name: 'deploy', description: 'Ship it' }],
  references: [{ name: 'docs', path: '/work/docs' }],
}

describe('composerToken', () => {
  it('finds a trigger at the start or after whitespace', () => {
    expect(composerToken('/rev')).toEqual({ kind: 'command', query: 'rev', start: 0 })
    expect(composerToken('see\n@app')).toEqual({ kind: 'mention', query: 'app', start: 4 })
    expect(composerToken('me@example')).toBeNull()
  })

  it('ends at whitespace', () => {
    expect(composerToken('/review ')).toBeNull()
    expect(composerToken('@app.ts now')).toBeNull()
  })

  it('allows slashes in mentions but not in commands', () => {
    expect(composerToken('@src/comp')).toEqual({ kind: 'mention', query: 'src/comp', start: 0 })
    expect(composerToken('/usr/bin')).toBeNull()
  })
})

describe('openedToken', () => {
  it('opens when the trigger is typed', () => {
    expect(openedToken('', '/')?.kind).toBe('command')
    expect(openedToken('look at ', 'look at @')?.start).toBe(8)
  })

  it('stays closed when typing on, deleting back, or pasting a longer token', () => {
    expect(openedToken('/r', '/re')).toBeNull()
    expect(openedToken('/r', '/')).toBeNull()
    expect(openedToken('', '/review')).toBeNull()
  })
})

describe('token edits', () => {
  const text = 'please /re'
  const token = composerToken(text)!

  it('replaces the query, removes the token, and inserts an item', () => {
    expect(replaceTokenQuery(text, token, 'review ')).toBe('please /review ')
    expect(removeToken(text, token)).toBe('please ')
    expect(insertPaletteItem(text, token, { id: 'x', label: '/review', kind: 'command' })).toBe(
      'please /review '
    )
  })
})

describe('buildPaletteGroups', () => {
  it('lists command name matches before description matches', () => {
    const groups = buildPaletteGroups({ ...catalog, token: composerToken('/REV')! })
    expect(groups.map((group) => group.items.map((item) => item.label))).toEqual([
      ['/review', '/init'],
    ])
  })

  it('groups every mention kind and drops empty groups', () => {
    const all = buildPaletteGroups({ ...catalog, token: composerToken('@')! })
    expect(all.map((group) => group.heading)).toEqual(['Files', 'Agents', 'Skills', 'References'])

    const some = buildPaletteGroups({ ...catalog, files: [], token: composerToken('@dep')! })
    expect(some.map((group) => group.heading)).toEqual(['Skills'])
  })
})
