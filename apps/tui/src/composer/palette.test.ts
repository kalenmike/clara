import { describe, expect, it } from 'vitest'
import type { LocalCommandSpec } from '../commands/local.ts'
import { buildPalette } from './palette.ts'
import type { Token } from './token.ts'

const locals: LocalCommandSpec[] = [
  { name: 'spaces', usage: '/spaces', description: 'Switch Spaces' },
  { name: 'help', usage: '/help', description: 'Show help' },
]

function command(query: string): Token {
  return { kind: 'command', start: 0, end: query.length + 1, query }
}

function mention(query: string): Token {
  return { kind: 'mention', start: 0, end: query.length + 1, query }
}

describe('buildPalette', () => {
  it('returns nothing without a token', () => {
    expect(buildPalette({ token: null, localCommands: locals })).toEqual([])
  })
})

describe('buildPalette commands', () => {
  it('puts local commands before harness commands', () => {
    const items = buildPalette({
      token: command(''),
      localCommands: locals,
      harnessCommands: [{ name: 'build', description: 'Build it' }],
      harnessKind: 'opencode',
    })
    expect(items.map((item) => item.label)).toEqual(['/spaces', '/help', '/build'])
    expect(items.map((item) => item.badge)).toEqual(['clara', 'clara', 'opencode'])
    expect(items.map((item) => item.value)).toEqual(['/spaces ', '/help ', '/build '])
  })

  it('filters commands by label and description, case-insensitively', () => {
    const input = {
      token: command('HELP'),
      localCommands: locals,
      harnessCommands: [{ name: 'build', description: 'Show the help output' }],
      harnessKind: 'opencode',
    }
    expect(buildPalette(input).map((item) => item.label)).toEqual(['/help', '/build'])
    expect(buildPalette({ ...input, token: command('switch') }).map((item) => item.label)).toEqual([
      '/spaces',
    ])
  })

  it('never offers a harness command that collides with a reserved name', () => {
    const items = buildPalette({
      token: command(''),
      localCommands: locals,
      harnessCommands: [
        { name: 'help', description: 'Harness help' },
        { name: 'build', description: 'Build it' },
      ],
      harnessKind: 'opencode',
    })
    expect(items.map((item) => item.label)).toEqual(['/spaces', '/help', '/build'])
  })

  it('keeps badged descriptions from command metadata', () => {
    const [spaces] = buildPalette({
      token: command('sp'),
      localCommands: locals,
    })
    expect(spaces).toMatchObject({
      id: 'local:spaces',
      label: '/spaces',
      description: 'Switch Spaces',
      group: 'Clara commands',
      badge: 'clara',
    })
  })
})

describe('buildPalette mentions', () => {
  it('lists files, agents, skills, then references', () => {
    const items = buildPalette({
      token: mention(''),
      files: ['src/main.ts'],
      agents: [{ name: 'build', description: 'Builder' }],
      skills: [{ name: 'pdf' }],
      references: [{ name: 'docs' }],
    })
    expect(items.map((item) => item.label)).toEqual(['@src/main.ts', '@build', '@pdf', '@docs'])
    expect(items.map((item) => item.group)).toEqual(['Files', 'Agents', 'Skills', 'References'])
    expect(items.map((item) => item.value)).toEqual(['@src/main.ts ', '@build ', '@pdf ', '@docs '])
  })

  it('filters by label and description', () => {
    const input = {
      token: mention('buil'),
      files: ['src/build.ts', 'src/main.ts'],
      agents: [{ name: 'build', description: 'Builder' }],
      skills: [{ name: 'review', description: 'Build review' }],
    }
    expect(buildPalette(input).map((item) => item.label)).toEqual([
      '@src/build.ts',
      '@build',
      '@review',
    ])
  })

  it('caps the result at twelve items', () => {
    const files = Array.from({ length: 20 }, (_, index) => `file-${index}.ts`)
    const items = buildPalette({ token: mention(''), files })
    expect(items).toHaveLength(12)
    expect(items[0]!.label).toBe('@file-0.ts')
    expect(items[11]!.label).toBe('@file-11.ts')
  })
})
