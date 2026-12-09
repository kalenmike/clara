import { expect, it } from 'vitest'
import { CONTROL_TOOL_OPTIONS, START_TOOL_INPUT } from './index.ts'

it('registers Clara control tools as native tools', () => {
  expect(CONTROL_TOOL_OPTIONS.namespace).toBe('clara')
  expect(CONTROL_TOOL_OPTIONS.codemode).toBe(false)
})

it('the interface start tool accepts only the request', () => {
  expect(Object.keys(START_TOOL_INPUT.properties)).toEqual(['prompt'])
  expect(START_TOOL_INPUT.required).toEqual(['prompt'])
  expect(START_TOOL_INPUT.additionalProperties).toBe(false)
})
