import { expect, it } from 'vitest'
import {
  applyDeliveryClaim,
  planDeliveries,
  reserveDelivery,
  type DeliveryAlert,
  type DeliveryRun,
} from '../src/delivery.ts'

const run = (overrides: Partial<DeliveryRun> = {}): DeliveryRun => ({
  id: 12,
  state: 'running',
  pipeline_ref: 'std:software/feature',
  parent_run_id: null,
  origin_thread_id: 'ses_origin',
  origin_harness: 'opencode',
  origin_agent: 'clara',
  ...overrides,
})

const alert = (overrides: Partial<DeliveryAlert> = {}): DeliveryAlert => ({
  id: 7,
  run_id: 12,
  step_path: '1-create_spec',
  kind: 'failure',
  title: 'Step failed: create_spec',
  body: 'The spec step failed.',
  ...overrides,
})

const empty = () => ({ deliveredAlerts: new Set<number>(), deliveredRuns: new Set<number>() })

it('plans a new alert for a running run', () => {
  const messages = planDeliveries({
    runs: [run()],
    alerts: [alert()],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
  expect(messages[0].runID).toBe(12)
  expect(messages[0].threadID).toBe('ses_origin')
  expect(messages[0].alertIDs).toEqual([7])
  expect(messages[0].terminal).toBe(false)
  expect(messages[0].text).toMatch(/run 12/)
  expect(messages[0].text).toMatch(/Do not start a new run/)
})

it('does not repeat a delivered alert', () => {
  const messages = planDeliveries({
    runs: [run()],
    alerts: [alert()],
    deliveredAlerts: new Set([7]),
    deliveredRuns: new Set(),
    interfaceAgent: 'clara',
  })
  expect(messages).toEqual([])
})

it('plans one terminal message for a finished root run', () => {
  const messages = planDeliveries({
    runs: [run({ state: 'completed' })],
    alerts: [],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
  expect(messages[0].terminal).toBe(true)
  expect(messages[0].text).toMatch(/completed/)
})

it('includes new alerts in the terminal message and marks all of them', () => {
  const messages = planDeliveries({
    runs: [run({ state: 'failed', error: 'tests failed' })],
    alerts: [alert({ id: 9 }), alert({ id: 10, kind: 'budget' })],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
  expect(messages[0].alertIDs).toEqual([9, 10])
  expect(messages[0].terminal).toBe(true)
  expect(messages[0].text).toMatch(/failed: tests failed/)
  expect(messages[0].text).toMatch(/budget/)
})

it('does not repeat a finished run', () => {
  const messages = planDeliveries({
    runs: [run({ state: 'completed' })],
    alerts: [],
    deliveredAlerts: new Set(),
    deliveredRuns: new Set([12]),
    interfaceAgent: 'clara',
  })
  expect(messages).toEqual([])
})

it('skips terminal child runs', () => {
  const messages = planDeliveries({
    runs: [run({ state: 'completed', parent_run_id: 3 })],
    alerts: [],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages).toEqual([])
})

it('skips a run with no origin thread', () => {
  const messages = planDeliveries({
    runs: [run({ origin_thread_id: null, state: 'completed' })],
    alerts: [alert()],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages).toEqual([])
})

it('skips an origin owned by another agent', () => {
  const messages = planDeliveries({
    runs: [run({ origin_agent: 'build' })],
    alerts: [alert()],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages).toEqual([])
})

it('allows a run whose origin agent was not recorded', () => {
  const messages = planDeliveries({
    runs: [run({ origin_agent: null })],
    alerts: [alert()],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
})

it('limits the alert detail in a message', () => {
  const messages = planDeliveries({
    runs: [run()],
    alerts: [
      alert({ id: 1 }),
      alert({ id: 2 }),
      alert({ id: 3 }),
      alert({ id: 4 }),
      alert({ id: 5 }),
    ],
    ...empty(),
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
  expect(messages[0].alertIDs.length).toBe(5)
  expect(messages[0].text).toMatch(/2 more open alert/)
})

it('reserveDelivery marks a terminal run and its alerts delivered', () => {
  const state = { alerts: new Set<number>(), runs: new Set<number>() }
  reserveDelivery(state, {
    runID: 12,
    threadID: 'ses_origin',
    alertIDs: [7],
    terminal: true,
    text: 'Clara run 12 completed.',
  })
  expect([...state.runs]).toEqual([12])
  expect([...state.alerts]).toEqual([7])
})

it('reserveDelivery rollback removes only ids it added', () => {
  const state = { alerts: new Set([7]), runs: new Set([12]) }
  const rollback = reserveDelivery(state, {
    runID: 12,
    threadID: 'ses_origin',
    alertIDs: [7, 8],
    terminal: true,
    text: 'Clara run 12 completed.',
  })
  expect([...state.alerts]).toEqual([7, 8])
  rollback()
  expect([...state.alerts]).toEqual([7])
  expect([...state.runs]).toEqual([12])
})

it('a reserved terminal run is not planned again', () => {
  const state = { alerts: new Set<number>(), runs: new Set<number>() }
  const messages = planDeliveries({
    runs: [run({ state: 'completed' })],
    alerts: [],
    deliveredAlerts: state.alerts,
    deliveredRuns: state.runs,
    interfaceAgent: 'clara',
  })
  expect(messages.length).toBe(1)
  reserveDelivery(state, messages[0])
  expect(
    planDeliveries({
      runs: [run({ state: 'completed' })],
      alerts: [],
      deliveredAlerts: state.alerts,
      deliveredRuns: state.runs,
      interfaceAgent: 'clara',
    })
  ).toEqual([])
})

it('applies only the terminal run and alerts the orchestrator claimed', () => {
  const [message] = planDeliveries({
    runs: [run({ state: 'failed' })],
    alerts: [alert({ id: 7, title: 'Alert seven' }), alert({ id: 8, title: 'Alert eight' })],
    deliveredAlerts: new Set(),
    deliveredRuns: new Set(),
    interfaceAgent: 'clara',
  })

  const claimed = applyDeliveryClaim(message, { terminal: true, alerts: [8] })
  expect(claimed).toBeTruthy()
  expect(claimed.alertIDs).toEqual([8])
  expect(claimed.alerts?.map((item) => item.id)).toEqual([8])
  expect(claimed.text).toMatch(/Alert eight/)
  expect(claimed.text).not.toMatch(/Alert seven/)
})

it('drops a message another instance already claimed', () => {
  const [terminal] = planDeliveries({
    runs: [run({ state: 'completed' })],
    alerts: [],
    deliveredAlerts: new Set(),
    deliveredRuns: new Set(),
    interfaceAgent: 'clara',
  })
  expect(applyDeliveryClaim(terminal, { terminal: false, alerts: [] })).toBe(null)

  const [escalation] = planDeliveries({
    runs: [run()],
    alerts: [alert({ id: 7 })],
    deliveredAlerts: new Set(),
    deliveredRuns: new Set(),
    interfaceAgent: 'clara',
  })
  expect(applyDeliveryClaim(escalation, { terminal: false, alerts: [] })).toBe(null)
})
