import { describe, expect, it } from 'vitest'
import {
  epochTime,
  formatEpoch,
  runnerEngineState,
  runnerWorkspacePaths,
  uniqueWorkspacePaths,
} from './runners.ts'

describe('runner helpers', () => {
  it('never reads a reported moment as future', () => {
    expect(formatEpoch(2_000, 1_000)).toBe(formatEpoch(2_000, 2_000))
    expect(formatEpoch(Number.NaN, 1_000)).toBe('—')
  })

  it('labels engine states', () => {
    const engine = { url: 'http://127.0.0.1:8789', reachable: true, error: null }
    expect(runnerEngineState(engine)).toEqual({ label: 'Reachable', tone: 'success' })
    expect(runnerEngineState({ ...engine, reachable: false, error: 'down' })).toEqual({
      label: 'Unreachable',
      tone: 'warning',
    })
  })

  it('deduplicates workspace paths and formats epoch times', () => {
    expect(runnerWorkspacePaths([{ path: '/a' }, { path: '/b' }])).toEqual(['/a', '/b'])
    expect(runnerWorkspacePaths(undefined)).toEqual([])
    expect(uniqueWorkspacePaths(['/a', '/b'], ['/b', '/c'])).toEqual(['/a', '/b', '/c'])
    expect(epochTime(undefined)).toBeUndefined()
    expect(epochTime(Number.NaN)).toBeUndefined()
    expect(epochTime(1_700_000_000_000)).toBe(new Date(1_700_000_000_000).toISOString())
  })
})
