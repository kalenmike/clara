import { describe, expect, it } from 'vitest'
import { agentPickerStatus } from './agent-picker-status'

const base = { data: undefined, isPending: false, isError: false }

describe('agentPickerStatus', () => {
  it('shows the list once agents arrive', () => {
    expect(agentPickerStatus({ ...base, data: ['build'], isPending: false })).toBe('ready')
  })

  it('waits for the first catalog load', () => {
    expect(agentPickerStatus({ ...base, isPending: true })).toBe('loading')
  })

  it('offers a retry after a failed load', () => {
    expect(agentPickerStatus({ ...base, isError: true })).toBe('error')
  })

  it('keeps an empty catalog visible instead of hiding the control', () => {
    expect(agentPickerStatus({ ...base, data: [] })).toBe('empty')
  })

  it('keeps cached agents when a later refresh fails', () => {
    expect(agentPickerStatus({ ...base, data: ['build'], isError: true })).toBe('ready')
  })
})
