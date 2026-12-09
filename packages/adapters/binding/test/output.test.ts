import { expect, it } from 'vitest'
import { capToolResult, TOOL_OUTPUT_LIMIT, truncateToolOutput } from '../src/output.ts'

it('leaves a short tool result unchanged', () => {
  const text = 'src/runtime.ts:42: budget check'
  expect(truncateToolOutput(text)).toBe(text)
})

it('truncates a long tool result and marks the omission', () => {
  const text = 'a'.repeat(TOOL_OUTPUT_LIMIT * 2)
  const capped = truncateToolOutput(text)
  expect(capped.length < text.length).toBeTruthy()
  expect(capped).toMatch(/characters truncated by Clara/)
  expect(capped.startsWith('a'.repeat(1_000))).toBeTruthy()
  expect(capped.endsWith('a'.repeat(1_000))).toBeTruthy()
})

it('caps the output string and text parts in a completed event', () => {
  const huge = { type: 'text', text: 't'.repeat(TOOL_OUTPUT_LIMIT + 10) }
  const small = { type: 'text', text: 'kept' }
  const file = { type: 'file', uri: 'file:///tmp/a.png', mime: 'image/png' }
  const event = {
    status: 'completed',
    result: {
      output: 'o'.repeat(TOOL_OUTPUT_LIMIT + 10),
      content: [huge, small, file],
      metadata: { exit: 0 },
    },
  }
  expect(capToolResult(event)).toBe(true)
  expect(event.result.output.length <= TOOL_OUTPUT_LIMIT + 200).toBeTruthy()
  expect(file.uri).toBe('file:///tmp/a.png')
  expect(event.result.metadata).toEqual({ exit: 0 })
  expect(huge.text.includes('truncated by Clara')).toBeTruthy()
})

it('does nothing for an event without a result', () => {
  expect(capToolResult({ status: 'error', error: { error: new Error('no') } })).toBe(false)
  expect(capToolResult(undefined)).toBe(false)
})
