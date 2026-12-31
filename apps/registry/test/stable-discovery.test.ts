import { describe, expect, it } from 'vitest'
import {
  adapterTagPrefix,
  isStableReleaseTag,
  isStableVersion,
  versionFromAdapterTag,
  versionFromTag,
} from '../src/releases.ts'
import type { AdapterKind } from '../src/types.ts'

const ADAPTER_KINDS: AdapterKind[] = ['opencode', 'claude', 'pi', 'antigravity', 'codex']

describe('stable version detection', () => {
  it('accepts versions without a prerelease segment', () => {
    expect(isStableVersion('1.2.3')).toBe(true)
    expect(isStableVersion('1.2.3+build')).toBe(true)
    expect(isStableVersion('')).toBe(false)
  })

  it('rejects versions with a prerelease segment', () => {
    expect(isStableVersion('0.1.0-dev+fc5827f')).toBe(false)
    expect(isStableVersion('0.3.0-rc.1')).toBe(false)
  })
})

describe('stable release tag detection', () => {
  it('checks core, desktop, terminal, and legacy tags by derived version', () => {
    expect(isStableReleaseTag('v0.2.0')).toBe(true)
    expect(isStableReleaseTag('v1.2.3+build')).toBe(true)
    expect(isStableReleaseTag('desktop-v0.3.0-rc.1')).toBe(false)
    expect(isStableReleaseTag('tui-v0.1.0-dev+fc5827f')).toBe(false)
    expect(isStableReleaseTag('adapters-v0.1.0')).toBe(true)
    expect(isStableReleaseTag('adapters-v0.1.0-dev+fc5827f')).toBe(false)
  })

  it('uses each adapter kind extractor so prefixes and versions match', () => {
    for (const kind of ADAPTER_KINDS) {
      const versionOf = (tag: string): string | undefined => versionFromAdapterTag(kind, tag)
      expect(isStableReleaseTag(`adapter-${kind}-v0.2.1`, versionOf)).toBe(true)
      expect(isStableReleaseTag(`adapter-${kind}-v1.2.3+build`, versionOf)).toBe(true)
      expect(isStableReleaseTag(`adapter-${kind}-v0.3.0-rc.1`, versionOf)).toBe(false)
      expect(isStableReleaseTag(`adapter-${kind}-v0.1.0-dev+fc5827f`, versionOf)).toBe(false)
      expect(isStableReleaseTag('adapters-v0.1.0', versionOf)).toBe(false)
    }

    expect(
      isStableReleaseTag('adapter-claude-v0.2.1', (tag) => versionFromAdapterTag('opencode', tag))
    ).toBe(false)
    expect(adapterTagPrefix('opencode')).toBe('adapter-opencode-v')
    expect(isStableReleaseTag('v0.2.0', versionFromTag)).toBe(true)
  })
})
