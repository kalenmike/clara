import { expect, it, vi } from 'vitest'
import { managedWorkTarget, recoverSessionWork, recoverWorkOrder } from './session-binding.ts'

const workspace = '/worktrees/fix-session-binding'

function info(clara: Record<string, unknown>, directory = workspace) {
  return { metadata: { clara }, location: { directory } }
}

it('reads a complete managed work target from session metadata', () => {
  expect(
    managedWorkTarget(
      info({ run_id: 21, step_path: '2-work/1-body', managed: true, attempt: 2 }),
      workspace
    )
  ).toEqual({ runID: 21, stepPath: '2-work/1-body', attempt: 2 })
})

it('trims the step path from metadata', () => {
  expect(
    managedWorkTarget(
      info({ run_id: 21, step_path: ' 2-work/1-body ', managed: true, attempt: 1 }),
      workspace
    )
  ).toEqual({ runID: 21, stepPath: '2-work/1-body', attempt: 1 })
})

it('ignores sessions that are not managed', () => {
  expect(managedWorkTarget(info({ run_id: 21, step_path: 'step', attempt: 1 }), workspace)).toBe(
    undefined
  )
  expect(
    managedWorkTarget(
      info({ run_id: 21, step_path: 'step', attempt: 1, managed: false }),
      workspace
    )
  ).toBe(undefined)
})

it('rejects a non-integer run id', () => {
  expect(
    managedWorkTarget(
      info({ run_id: '21', step_path: 'step', attempt: 1, managed: true }),
      workspace
    )
  ).toBe(undefined)
  expect(
    managedWorkTarget(
      info({ run_id: 2.5, step_path: 'step', attempt: 1, managed: true }),
      workspace
    )
  ).toBe(undefined)
})

it('rejects a missing or invalid attempt', () => {
  for (const attempt of [undefined, '2', 1.5, 0, -1]) {
    expect(
      managedWorkTarget(info({ run_id: 21, step_path: 'step', managed: true, attempt }), workspace)
    ).toBe(undefined)
  }
})

it('rejects a missing or empty step path', () => {
  expect(managedWorkTarget(info({ run_id: 21, managed: true, attempt: 1 }), workspace)).toBe(
    undefined
  )
  expect(
    managedWorkTarget(info({ run_id: 21, step_path: '   ', managed: true, attempt: 1 }), workspace)
  ).toBe(undefined)
})

it('does not adopt a session from another location', () => {
  expect(
    managedWorkTarget(
      info({ run_id: 21, step_path: 'step', managed: true, attempt: 1 }, '/worktrees/other'),
      workspace
    )
  ).toBe(undefined)
})

it('rejects a session with no location', () => {
  expect(
    managedWorkTarget(
      { metadata: { clara: { run_id: 21, step_path: 'step', managed: true, attempt: 1 } } },
      workspace
    )
  ).toBe(undefined)
})

it('verifies the attached work order matches the session target', async () => {
  const target = { runID: 21, stepPath: '2-work/1-body', attempt: 2 }
  const response = {
    run_id: 21,
    step_path: '2-work/1-body',
    work_token: 'token',
    attempt: 2,
    kind: 'agent',
  }
  const work = await recoverWorkOrder(target, async (received) => {
    expect(received).toBe(target)
    return response
  })
  expect(work).toBe(response)
})

it('rejects an attach response for a different work order', async () => {
  const target = { runID: 21, stepPath: '2-work/1-body', attempt: 2 }
  const base = { run_id: 21, step_path: '2-work/1-body', work_token: 'token' }

  await expect(recoverWorkOrder(target, async () => ({ ...base, run_id: 22 }))).rejects.toThrow(
    'attach returned run 22, not 21'
  )
  await expect(
    recoverWorkOrder(target, async () => ({ ...base, step_path: 'other' }))
  ).rejects.toThrow('attach returned step other, not 2-work/1-body')
  await expect(recoverWorkOrder(target, async () => ({ ...base, work_token: '' }))).rejects.toThrow(
    'attach returned no work token'
  )
  await expect(recoverWorkOrder(target, async () => undefined)).rejects.toThrow(
    'attach returned run undefined, not 21'
  )
})

it('only attaches a managed session that belongs to this location', async () => {
  const response = { run_id: 21, step_path: 'step', work_token: 'token' }
  const attach = vi.fn(async () => response)

  expect(
    await recoverSessionWork(
      info({ run_id: 21, step_path: 'step', managed: true, attempt: 1 }, '/worktrees/other'),
      workspace,
      attach
    )
  ).toBe(undefined)
  expect(
    await recoverSessionWork(
      info({ run_id: 21, step_path: 'step', managed: true }),
      workspace,
      attach
    )
  ).toBe(undefined)
  expect(attach).not.toHaveBeenCalled()

  await expect(
    recoverSessionWork(
      info({ run_id: 21, step_path: 'step', managed: true, attempt: 3 }),
      workspace,
      attach
    )
  ).resolves.toBe(response)
  expect(attach).toHaveBeenCalledWith({ runID: 21, stepPath: 'step', attempt: 3 })
})
