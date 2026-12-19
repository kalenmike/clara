import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { LabServiceStatus } from '@clara/api-contract'
import { LabServiceScreen, LabSurface } from './lab-page'
import { labServiceView, readableLabError, type LabServiceView } from '@/lib/desktop-lab'

vi.mock('@clara/lab', () => ({
  LabApp: () => <div data-testid="lab-app">Lab app mounted</div>,
  configureLabApi: vi.fn(),
}))
vi.mock('@clara/lab/styles.css', () => ({}))

function makeStatus(overrides: Partial<LabServiceStatus> = {}): LabServiceStatus {
  return { state: 'stopped', controllable: true, ...overrides }
}

function noticeView(status: LabServiceStatus): Extract<LabServiceView, { kind: 'notice' }> {
  const view = labServiceView({ desktop: true, engineReachable: true, status })
  if (view.kind !== 'notice') throw new Error(`expected a notice, got ${view.kind}`)
  return view
}

describe('LabServiceScreen', () => {
  it('shows the engine-off state with a start hint', () => {
    const html = renderToStaticMarkup(<LabServiceScreen view={{ kind: 'engine-off' }} />)

    expect(html).toContain('Clara Lab needs the engine')
    expect(html).toContain('clara services engine start')
    expect(html).not.toContain('Start Lab')
  })

  it('shows Start Lab for a controllable stopped service', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen view={noticeView(makeStatus({ state: 'stopped' }))} />
    )

    expect(html).toContain('Clara Lab is stopped')
    expect(html).toContain('Start Lab')
    expect(html).toContain('<button')
    expect(html).not.toContain('disabled=""')
  })

  it('disables Start Lab while the action is pending', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen view={noticeView(makeStatus({ state: 'stopped' }))} pending />
    )

    expect(html).toContain('Starting Clara Lab…')
    expect(html).toContain('disabled=""')
  })

  it('shows the start command instead of a button when not controllable', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen view={noticeView(makeStatus({ state: 'stopped', controllable: false }))} />
    )

    expect(html).toContain('clara services lab start')
    expect(html).not.toContain('Start Lab')
    expect(html).not.toContain('<button')
  })

  it('shows Restart Lab when running unhealthy with a readable error', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen
        view={noticeView(
          makeStatus({
            state: 'running',
            health: { ok: true, lastError: '{"error":{"message":"token mismatch"}}' },
          })
        )}
      />
    )

    expect(html).toContain('Clara Lab is running, but')
    expect(html).toContain('Restart Lab')
    expect(html).toContain('token mismatch')
    expect(html).not.toContain('{"error"')
  })

  it('shows the restart command when running unhealthy and not controllable', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen
        view={noticeView(
          makeStatus({
            state: 'running',
            controllable: false,
            health: { ok: true, connected: false },
          })
        )}
      />
    )

    expect(html).toContain('clara services lab restart')
    expect(html).not.toContain('Restart Lab')
    expect(html).not.toContain('<button')
  })

  it('renders an action failure without raw JSON', () => {
    const html = renderToStaticMarkup(
      <LabServiceScreen
        view={noticeView(makeStatus({ state: 'error', error: 'hub failed' }))}
        actionError={readableLabError(new Error('{"error":{"message":"token mismatch"}}'))}
      />
    )

    expect(html).toContain('Could not update Clara Lab')
    expect(html).toContain('token mismatch')
    expect(html).not.toContain('{"error"')
  })

  it('shows the loading splash while opening the lab', () => {
    const html = renderToStaticMarkup(<LabServiceScreen view={{ kind: 'loading' }} />)

    expect(html).toContain('Opening Clara Lab…')
  })
})

describe('LabSurface', () => {
  it('mounts LabApp only when the service view is ready', () => {
    const readyHtml = renderToStaticMarkup(<LabSurface view={{ kind: 'ready' }} control={null} />)
    expect(readyHtml).toContain('Lab app mounted')

    const noticeHtml = renderToStaticMarkup(
      <LabSurface view={{ kind: 'engine-off' }} control={null} />
    )
    expect(noticeHtml).not.toContain('Lab app mounted')
    expect(noticeHtml).toContain('Clara Lab needs the engine')
  })
})
