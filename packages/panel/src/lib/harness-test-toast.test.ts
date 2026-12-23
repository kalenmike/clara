import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PanelHarnessTestResult } from '@clara/shared-types'

const success = vi.fn()
const error = vi.fn()
vi.mock('@clara/ui/components/sonner', () => ({ toast: { success, error } }))

const { notifyHarnessTest, PANEL_TOASTER_ID } = await import('./harness-test-toast.ts')

function result(overrides: Partial<PanelHarnessTestResult> = {}): PanelHarnessTestResult {
  return {
    ok: true,
    code: 'ok',
    latencyMs: 42,
    checkedAt: '2026-12-23T00:00:00.000Z',
    ...overrides,
  }
}

const redact = (text: string) => text.replaceAll('secret', '••••')

describe('notifyHarnessTest', () => {
  beforeEach(() => {
    success.mockReset()
    error.mockReset()
  })

  it('reports a passing test as a success toast on the panel toaster', () => {
    notifyHarnessTest('OpenCode', result({ version: '2.1.1' }), redact)
    expect(success).toHaveBeenCalledWith('OpenCode: connection ok · 2.1.1 · 42 ms', {
      toasterId: PANEL_TOASTER_ID,
    })
    expect(error).not.toHaveBeenCalled()
  })

  it('reports a failure with plain copy and the redacted probe detail', () => {
    notifyHarnessTest(
      'Pi',
      result({ ok: false, code: 'timeout', message: 'no answer from secret host' }),
      redact
    )
    expect(error).toHaveBeenCalledWith('Pi: The harness did not answer in time.', {
      toasterId: PANEL_TOASTER_ID,
      description: 'no answer from •••• host',
    })
  })

  it('omits the description when the probe sent no message', () => {
    notifyHarnessTest('Pi', result({ ok: false, code: 'auth' }), redact)
    expect(error).toHaveBeenCalledWith("Pi: The harness rejected the adapter's credentials.", {
      toasterId: PANEL_TOASTER_ID,
    })
  })
})
