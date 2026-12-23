import { describe, expect, it } from 'vitest'
import { parseInstallOptions, resolveClaudeConfigFromOptions } from '../src/install.ts'
import type { ClaudeConfig } from '../src/config.ts'

describe('Claude install options', () => {
  it('reads harness flags', () => {
    expect(
      parseInstallOptions([
        '--pair',
        'clara-harness1_code',
        '--claude-path',
        '/usr/local/bin/claude',
        '--model',
        'sonnet',
        '--agent',
        'reviewer',
        '--permission-mode',
        'plan',
        '--max-turns',
        '12',
        '--max-budget',
        '3.5',
        '--concurrency',
        '4',
        '--idle-timeout',
        '30',
        '--additional-directory',
        '/work',
        '--additional-directory',
        '/data',
        '--no-service',
        '--skip-auth-check',
        '--dry-run',
      ])
    ).toEqual({
      pair: 'clara-harness1_code',
      claudePath: '/usr/local/bin/claude',
      model: 'sonnet',
      agent: 'reviewer',
      permissionMode: 'plan',
      noService: true,
      skipAuthCheck: true,
      dryRun: true,
      force: false,
      maxTurns: 12,
      maxBudgetUsd: 3.5,
      concurrency: 4,
      idleTimeoutMinutes: 30,
      additionalDirectories: ['/work', '/data'],
    })
  })

  it('rejects an unknown permission mode', () => {
    expect(() => parseInstallOptions(['--permission-mode', 'yolo'])).toThrow(/permission-mode/)
  })

  it('rejects an invalid idle timeout', () => {
    for (const value of ['0', '-5', 'abc', 'Infinity']) {
      expect(() => parseInstallOptions(['--idle-timeout', value])).toThrow(
        '--idle-timeout must be a positive number'
      )
    }
  })

  it('reads an endpoint and provider override', () => {
    expect(
      parseInstallOptions([
        '--base-url',
        'http://host.docker.internal:11434',
        '--provider-id',
        'ollama',
        '--provider-name',
        'Ollama',
      ])
    ).toMatchObject({
      baseUrl: 'http://host.docker.internal:11434',
      provider: { id: 'ollama', name: 'Ollama' },
    })
  })

  it('requires a provider id with a provider name', () => {
    expect(() => parseInstallOptions(['--provider-name', 'Ollama'])).toThrow(/provider-id/)
  })

  it('keeps saved config when reusing an existing install', async () => {
    const existing: ClaudeConfig = {
      claudePath: '/saved/bin/claude',
      baseUrl: 'http://localhost:11434',
      provider: { id: 'ollama', name: 'Ollama' },
      model: 'saved-model',
      agent: 'reviewer',
      permissionMode: 'plan',
      permissionPrompts: 'none',
      maxTurns: 12,
      idleTimeoutMinutes: 20,
      additionalDirectories: ['/work'],
      allowDangerouslySkipPermissions: true,
    }
    const resolved = await resolveClaudeConfigFromOptions({ reusePairing: true }, existing)
    expect(resolved).toMatchObject(existing)
  })

  it('applies explicit install options over saved config without dropping the rest', async () => {
    const existing: ClaudeConfig = {
      claudePath: '/saved/bin/claude',
      model: 'saved-model',
      additionalDirectories: ['/work'],
      permissionPrompts: 'none',
    }
    const resolved = await resolveClaudeConfigFromOptions(
      {
        claudePath: '/new/bin/claude',
        model: 'new-model',
        provider: { id: 'ollama' },
      },
      existing
    )
    expect(resolved).toEqual({
      claudePath: '/new/bin/claude',
      model: 'new-model',
      provider: { id: 'ollama' },
      additionalDirectories: ['/work'],
      permissionPrompts: 'none',
    })
  })
})
