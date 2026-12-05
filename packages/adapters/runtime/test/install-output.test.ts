import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createInstallReporter,
  describePairing,
  describeService,
  installLogPath,
} from '../src/install-output.ts'
import { adapterPaths } from '../src/paths.ts'

let root: string
let paths: ReturnType<typeof adapterPaths>

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'clara-install-output-'))
  paths = adapterPaths('fake', {
    CLARA_CONFIG_DIR: join(root, 'config'),
    CLARA_DATA_DIR: join(root, 'data'),
  })
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function reporter(args: string[] = []) {
  return createInstallReporter({ label: 'Fake', version: '0.1.0', paths, args })
}

describe('adapter install output', () => {
  it('prints a summary and writes the full action log', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const output = reporter()
      output.action(['stop adapter process', 'write adapter config /tmp/config.json'])
      output.summary(['Found the harness', describePairing(true)])
      output.warning('The harness is not ready')
      output.flush()

      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).toContain('Clara Fake adapter 0.1.0')
      expect(printed).toContain('✓ Found the harness')
      expect(printed).toContain('✓ Reused the existing pairing')
      expect(printed).not.toContain('write adapter config')
      expect(printed).toContain(`Details: ${installLogPath(paths)}`)
      expect(error).toHaveBeenCalledWith(expect.stringContaining('The harness is not ready'))

      const logText = readFileSync(installLogPath(paths), 'utf8')
      expect(logText).toContain('write adapter config /tmp/config.json')
      expect(logText).toContain('warn The harness is not ready')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('prints every action in verbose mode', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const output = reporter(['--verbose'])
      output.action('stop adapter process')
      output.action('write adapter config /tmp/config.json')
      output.summary('Found the harness')
      output.flush()

      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).toContain('• stop adapter process')
      expect(printed).toContain('• write adapter config /tmp/config.json')
      expect(printed).not.toContain('✓ Found the harness')
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('keeps quiet mode to warnings and the log path', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const output = reporter(['--quiet'])
      output.action('write adapter config /tmp/config.json')
      output.summary('Found the harness')
      output.warning('The harness is not ready')
      output.flush()

      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).not.toContain('Clara Fake adapter')
      expect(printed).not.toContain('Found the harness')
      expect(printed).toContain(`Details: ${installLogPath(paths)}`)
      expect(error).toHaveBeenCalledWith(expect.stringContaining('The harness is not ready'))
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('does not write a log during a dry run', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const output = reporter(['--dry-run'])
      output.action('write adapter config /tmp/config.json')
      output.flush()

      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).toContain('• write adapter config /tmp/config.json')
      expect(existsSync(installLogPath(paths))).toBe(false)
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })

  it('skips the summary when the install fails', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const output = reporter()
      output.action('write adapter config /tmp/config.json')
      output.summary('Found the harness')
      output.flush({ failed: true })

      const printed = log.mock.calls.map((call) => String(call[0])).join('\n')
      expect(printed).not.toContain('Clara Fake adapter')
      expect(printed).not.toContain('Found the harness')
      expect(printed).toContain(`Details: ${installLogPath(paths)}`)
    } finally {
      log.mockRestore()
      error.mockRestore()
    }
  })
})

describe('install output descriptions', () => {
  it('names the pairing and service steps', () => {
    expect(describePairing(true)).toBe('Reused the existing pairing')
    expect(describePairing(false)).toBe('Paired with the hub')
    expect(describeService({ service: 'systemd', actions: [] })).toBe(
      'Installed the systemd user service'
    )
    expect(describeService({ service: 'launchd', actions: [] })).toBe('Installed the launch agent')
    expect(describeService({ service: 'process', actions: [] })).toBe(
      'Started the adapter in the background'
    )
    expect(describeService({ service: 'none', actions: [] })).toBeUndefined()
  })
})
