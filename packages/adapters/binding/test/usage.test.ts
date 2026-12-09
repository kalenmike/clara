import { expect, it } from 'vitest'
import { budgetTokenDelta, budgetTokenTotal, tokenDelta, tokenTotal } from '../src/usage.ts'

it('sums every model token field', () => {
  expect(
    tokenTotal({
      input: 1_000,
      output: 200,
      reasoning: 50,
      cache: { read: 300, write: 25 },
    })
  ).toBe(1_575)
})

it('uses a reported total when it is larger than the fields', () => {
  expect(tokenTotal({ input: 10, total: 25 })).toBe(25)
})

it('ignores missing, negative, and non-finite values', () => {
  expect(tokenTotal(undefined)).toBe(0)
  expect(tokenTotal({ input: -5, output: Number.NaN, reasoning: Infinity })).toBe(0)
})

it('weights cached tokens down for budget enforcement', () => {
  expect(
    budgetTokenTotal({
      input: 1_000,
      output: 200,
      reasoning: 50,
      cache: { read: 3_000, write: 0 },
    })
  ).toBe(1_550)
  expect(budgetTokenTotal({ input: 10, cache: { read: 4 }, total: 99 })).toBe(11)
  expect(budgetTokenTotal({ total: 42 })).toBe(42)
  expect(budgetTokenTotal(undefined)).toBe(0)
})

it('tracks a separate cache-weighted high-water mark per message', () => {
  const seen = new Map<string, number>()
  const usage = { input: 100, output: 20, cache: { read: 1_000 } }
  expect(budgetTokenDelta(seen, 'msg_1', usage)).toBe(220)
  expect(budgetTokenDelta(seen, 'msg_1', usage)).toBe(0)
  expect(budgetTokenDelta(seen, 'msg_1', { ...usage, output: 40 })).toBe(20)
})

it('counts a message once when the same usage arrives twice', () => {
  const seen = new Map<string, number>()
  const usage = { input: 100, output: 20 }
  expect(tokenDelta(seen, 'msg_1', usage)).toBe(120)
  expect(tokenDelta(seen, 'msg_1', usage)).toBe(0)
})

it('counts only the growth of a streaming message', () => {
  const seen = new Map<string, number>()
  expect(tokenDelta(seen, 'msg_1', { input: 100, output: 10 })).toBe(110)
  expect(tokenDelta(seen, 'msg_1', { input: 100, output: 40 })).toBe(30)
  expect(tokenDelta(seen, 'msg_1', { input: 100, output: 40 })).toBe(0)
})

it('keeps messages independent', () => {
  const seen = new Map<string, number>()
  expect(tokenDelta(seen, 'msg_1', { input: 50 })).toBe(50)
  expect(tokenDelta(seen, 'msg_2', { input: 25 })).toBe(25)
  expect(tokenDelta(seen, 'msg_1', { input: 75 })).toBe(25)
})

it('ignores an empty message id', () => {
  const seen = new Map<string, number>()
  expect(tokenDelta(seen, '', { input: 50 })).toBe(0)
  expect(seen.size).toBe(0)
})
