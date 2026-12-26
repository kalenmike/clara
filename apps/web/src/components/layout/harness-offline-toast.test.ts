import { describe, expect, it, vi } from 'vitest'
import {
  createHarnessOfflineToast,
  HARNESS_OFFLINE_TOAST_ID,
  HARNESS_PANEL_PATH,
  type HarnessOfflineToastApi,
} from './harness-offline-toast.ts'
import type { HarnessOfflineIssue } from './harness-banner-state.ts'

function setup() {
  const error = vi.fn<HarnessOfflineToastApi['error']>()
  const dismiss = vi.fn<HarnessOfflineToastApi['dismiss']>()
  const navigate = vi.fn<(path: string) => void>()
  const controller = createHarnessOfflineToast({ error, dismiss })
  return { controller, error, dismiss, navigate }
}

const issue = (key: string, detail: string): HarnessOfflineIssue => ({ key, detail })

describe('createHarnessOfflineToast', () => {
  it('shows a standard error toast whose action opens the panel devices', () => {
    const { controller, error, dismiss, navigate } = setup()

    controller.sync('space-a', issue('a', 'Build box is offline.'), navigate)

    expect(error).toHaveBeenCalledOnce()
    const [title, options] = error.mock.calls[0]
    expect(title).toBe('Harness unavailable')
    expect(options).toMatchObject({
      id: HARNESS_OFFLINE_TOAST_ID,
      description: 'Build box is offline. Manage adapters in the hub panel.',
      action: { label: 'Open panel' },
    })
    expect(navigate).not.toHaveBeenCalled()

    options.action.onClick()
    expect(dismiss).toHaveBeenCalledWith(HARNESS_OFFLINE_TOAST_ID)
    expect(navigate).toHaveBeenCalledWith(HARNESS_PANEL_PATH)
  })

  it('does not repeat an unchanged diagnosis through rerenders or reconnect', () => {
    const { controller, error, dismiss, navigate } = setup()
    const first = issue('a', 'Build box is offline.')

    controller.sync('space-a', first, navigate)
    controller.sync('space-a', { ...first }, navigate)
    // A second effect pass for the same diagnosis, as StrictMode runs it.
    controller.sync('space-a', first, navigate)

    expect(error).toHaveBeenCalledOnce()
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('dismisses on recovery and stays quiet when the same diagnosis returns', () => {
    const { controller, error, dismiss, navigate } = setup()
    const first = issue('a', 'Build box is offline.')

    controller.sync('space-a', first, navigate)
    controller.sync('space-a', undefined, navigate)
    expect(dismiss).toHaveBeenCalledWith(HARNESS_OFFLINE_TOAST_ID)

    controller.sync('space-a', first, navigate)
    expect(error).toHaveBeenCalledOnce()
    expect(dismiss).toHaveBeenCalledTimes(2)
  })

  it('replaces the active toast when the diagnosis changes', () => {
    const { controller, error, dismiss, navigate } = setup()
    const partial = issue('a', 'OpenCode adapter is offline on Build box.')
    const whole = issue('b', 'Build box is offline.')

    controller.sync('space-a', partial, navigate)
    controller.sync('space-a', whole, navigate)

    expect(error).toHaveBeenCalledTimes(2)
    expect(error.mock.calls[1][1].description).toBe(
      'Build box is offline. Manage adapters in the hub panel.'
    )
    expect(error.mock.calls[1][1].id).toBe(HARNESS_OFFLINE_TOAST_ID)
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('shows a new Space diagnosis in place of the active toast', () => {
    const { controller, error, dismiss, navigate } = setup()
    const first = issue('a', 'Build box is offline.')

    controller.sync('space-a', first, navigate)
    controller.sync('space-b', first, navigate)

    expect(error).toHaveBeenCalledTimes(2)
    expect(error.mock.calls[1][1].id).toBe(HARNESS_OFFLINE_TOAST_ID)
    expect(dismiss).not.toHaveBeenCalled()
  })

  it('never shows a toast without both a Space and an offline diagnosis', () => {
    const { controller, error, navigate } = setup()

    controller.sync(undefined, issue('a', 'Build box is offline.'), navigate)
    controller.sync('space-a', undefined, navigate)

    expect(error).not.toHaveBeenCalled()
  })
})
