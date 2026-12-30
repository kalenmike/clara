import { describe, expect, it } from 'vitest'
import { isReservedCommand, LOCAL_COMMANDS, parseLocalCommand } from './local.ts'

describe('LOCAL_COMMANDS', () => {
  it('lists exactly the reserved commands in palette order', () => {
    expect(LOCAL_COMMANDS.map((command) => command.name)).toEqual([
      'spaces',
      'projects',
      'harness',
      'models',
      'agents',
      'threads',
      'new',
      'archive',
      'snooze',
      'interrupt',
      'permissions',
      'yolo',
      'help',
      'quit',
    ])
  })

  it('gives every command a usage and a description', () => {
    for (const command of LOCAL_COMMANDS) {
      expect(command.usage).toBe(`/${command.name}`)
      expect(command.description.length).toBeGreaterThan(0)
    }
  })
})

describe('parseLocalCommand', () => {
  it('parses a bare command', () => {
    expect(parseLocalCommand('/spaces')).toEqual({ name: 'spaces', args: [] })
    expect(parseLocalCommand('/archive')).toEqual({ name: 'archive', args: [] })
    expect(parseLocalCommand('/yolo on')).toEqual({ name: 'yolo', args: ['on'] })
    expect(parseLocalCommand('/snooze')).toEqual({ name: 'snooze', args: [] })
    expect(parseLocalCommand('/quit')).toEqual({ name: 'quit', args: [] })
  })

  it('parses arguments', () => {
    expect(parseLocalCommand('/new My thread')).toEqual({ name: 'new', args: ['My', 'thread'] })
    expect(parseLocalCommand('/permissions once')).toEqual({
      name: 'permissions',
      args: ['once'],
    })
  })

  it('ignores surrounding whitespace and repeats', () => {
    expect(parseLocalCommand('  /new   a  b  ')).toEqual({ name: 'new', args: ['a', 'b'] })
  })

  it('accepts command names in any case', () => {
    expect(parseLocalCommand('/HELP')).toEqual({ name: 'help', args: [] })
  })

  it('rejects names that only start with a reserved word', () => {
    expect(parseLocalCommand('/spaceship')).toBeNull()
    expect(parseLocalCommand('/newer')).toBeNull()
  })

  it('rejects non-commands', () => {
    expect(parseLocalCommand('spaces')).toBeNull()
    expect(parseLocalCommand('hello /spaces')).toBeNull()
    expect(parseLocalCommand('/')).toBeNull()
    expect(parseLocalCommand('')).toBeNull()
  })
})

describe('isReservedCommand', () => {
  it('accepts names with and without the leading slash', () => {
    expect(isReservedCommand('spaces')).toBe(true)
    expect(isReservedCommand('/spaces')).toBe(true)
    expect(isReservedCommand('HELP')).toBe(true)
  })

  it('rejects harness commands that are not reserved', () => {
    expect(isReservedCommand('build')).toBe(false)
    expect(isReservedCommand('/spaceship')).toBe(false)
    expect(isReservedCommand('')).toBe(false)
  })
})
