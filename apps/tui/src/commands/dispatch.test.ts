import { describe, expect, it } from 'vitest'
import { planSend } from './dispatch.ts'

const options = {
  harnessCommands: ['build', 'review', 'help', 'spaces'],
  harnessKind: 'opencode',
}

describe('blank input', () => {
  it('is not a send', () => {
    expect(planSend('', options)).toBeNull()
    expect(planSend('   \n\t ', options)).toBeNull()
  })
})

describe('local commands', () => {
  it('routes a reserved command locally', () => {
    expect(planSend('/spaces', options)).toEqual({
      kind: 'local',
      command: { name: 'spaces', args: [] },
    })
  })

  it('keeps local command arguments', () => {
    expect(planSend('/permissions once', options)).toEqual({
      kind: 'local',
      command: { name: 'permissions', args: ['once'] },
    })
  })

  it('lets a reserved name win over a harness command with the same name', () => {
    expect(planSend('/help', options)).toEqual({
      kind: 'local',
      command: { name: 'help', args: [] },
    })
    expect(planSend('/spaces now', options)).toEqual({
      kind: 'local',
      command: { name: 'spaces', args: ['now'] },
    })
  })

  it('routes archive and snooze locally even when the harness advertises them', () => {
    const overlapping = {
      harnessCommands: ['archive', 'snooze'],
      harnessKind: 'opencode',
    }
    expect(planSend('/archive', overlapping)).toEqual({
      kind: 'local',
      command: { name: 'archive', args: [] },
    })
    expect(planSend('/snooze', overlapping)).toEqual({
      kind: 'local',
      command: { name: 'snooze', args: [] },
    })
  })

  it('does not send a namespaced reserved name to the harness', () => {
    expect(planSend('/opencode:help', options)).toEqual({
      kind: 'local',
      command: { name: 'help', args: [] },
    })
  })
})

describe('harness commands', () => {
  it('routes a known command with its arguments', () => {
    expect(planSend('/build the thing', options)).toEqual({
      kind: 'command',
      name: 'build',
      text: 'the thing',
    })
  })

  it('routes a known command without arguments', () => {
    expect(planSend('/review', options)).toEqual({
      kind: 'command',
      name: 'review',
      text: '',
    })
  })

  it('routes a namespaced command when the kind matches', () => {
    expect(planSend('/opencode:build now', options)).toEqual({
      kind: 'command',
      name: 'build',
      text: 'now',
    })
    expect(planSend('/OPENCODE:build', options)).toEqual({
      kind: 'command',
      name: 'build',
      text: '',
    })
  })

  it('requires a matching kind for a namespaced command', () => {
    expect(planSend('/claude:build', options)).toEqual({ kind: 'prompt', text: '/claude:build' })
    expect(planSend('/opencode:build', { harnessCommands: ['build'] })).toEqual({
      kind: 'prompt',
      text: '/opencode:build',
    })
  })
})

describe('prompts', () => {
  it('trims ordinary text', () => {
    expect(planSend('  hello world \n', options)).toEqual({
      kind: 'prompt',
      text: 'hello world',
    })
  })

  it('sends an unknown slash command as a prompt', () => {
    expect(planSend('/unknown thing', options)).toEqual({
      kind: 'prompt',
      text: '/unknown thing',
    })
  })

  it('does not treat a mid-text slash as a command', () => {
    expect(planSend('see /build', options)).toEqual({ kind: 'prompt', text: 'see /build' })
  })
})
