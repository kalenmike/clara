import { expect, it } from 'vitest'
import { planMissingControl, settleBinding } from './index.ts'
import type { SettleBinding } from './index.ts'

it('asks once for a control call before inferring a result', () => {
  expect(planMissingControl({ kind: 'agent', corrected: false })).toBe('correct')
  expect(planMissingControl({ kind: 'agent', corrected: true })).toBe('fail')
  expect(planMissingControl({ kind: 'agent', corrected: true, lastText: 'auth refactored' })).toBe(
    'complete'
  )
  expect(planMissingControl({ kind: 'agent', corrected: true, lastText: '   ' })).toBe('fail')
})

it('never infers a router decision from prose', () => {
  expect(planMissingControl({ kind: 'router', corrected: false })).toBe('fail')
  expect(planMissingControl({ kind: 'router', corrected: true, lastText: 'feature' })).toBe('fail')
})

it('a settled binding is never asked for another control call', () => {
  expect(planMissingControl({ kind: 'agent', closed: true })).toBe('ignore')
  expect(planMissingControl({ kind: 'router', closed: true })).toBe('ignore')
  expect(
    planMissingControl({ kind: 'agent', closed: true, corrected: true, lastText: 'done' })
  ).toBe('ignore')
})

it('a managed worker keeps its closed binding until it goes idle', () => {
  const timer = setInterval(() => {}, 60_000)
  timer.unref?.()
  const active = new Map<string, SettleBinding>([
    ['ses_worker', { session: 'ses_worker', managed: true, closed: false, beatTimer: timer }],
  ])
  const lastTurn = new Map([['ses_worker', 1]])

  const work = settleBinding(active, lastTurn, 'ses_worker')

  expect(work?.closed).toBe(true)
  expect(work?.beatTimer).toBe(undefined)
  expect(active.has('ses_worker')).toBe(true)
  expect(lastTurn.has('ses_worker')).toBe(true)
})

it('a fallback binding detaches without touching the human session', () => {
  const active = new Map<string, SettleBinding>([
    ['ses_human', { session: 'ses_human', managed: false, closed: false }],
  ])
  const lastTurn = new Map([['ses_human', 1]])

  settleBinding(active, lastTurn, 'ses_human')

  expect(active.has('ses_human')).toBe(false)
  expect(lastTurn.has('ses_human')).toBe(false)
})

it('detaching a settled managed binding releases it', () => {
  const active = new Map<string, SettleBinding>([
    ['ses_worker', { session: 'ses_worker', managed: true, closed: true }],
  ])
  const lastTurn = new Map([['ses_worker', 1]])

  settleBinding(active, lastTurn, 'ses_worker', true)

  expect(active.has('ses_worker')).toBe(false)
  expect(lastTurn.has('ses_worker')).toBe(false)
})
