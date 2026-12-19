import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  RunningLocalNoDevice,
  RunningLocalUnavailable,
  RunningLocalUnavailableNotice,
  RunningThreadsUnavailable,
} from './running-machine-states'

describe('Running machine states', () => {
  it('explains how to make Local available and can switch to Remote', () => {
    const html = renderToStaticMarkup(<RunningLocalUnavailable onShowRemote={() => {}} />)

    expect(html).toContain('Local machine unavailable')
    expect(html).toContain('Clara Desktop')
    expect(html).toContain('hub host')
    expect(html).toContain('loopback')
    expect(html).toContain('View Remote')
  })

  it('shows a non-blocking Local unavailable notice for All scope', () => {
    const html = renderToStaticMarkup(<RunningLocalUnavailableNotice />)

    expect(html).toContain('Local machine unavailable.')
    expect(html).toContain('Showing remote devices only')
    expect(html).not.toContain('View Remote')
  })

  it('explains that an older hub does not report running Threads', () => {
    const html = renderToStaticMarkup(<RunningThreadsUnavailable />)

    expect(html).toContain('Running Threads unavailable')
    expect(html).toContain('does not report running Threads')
    expect(html).toContain('Update the hub')
  })

  it('names the local host when no adapter is online for it', () => {
    const html = renderToStaticMarkup(
      <RunningLocalNoDevice hostname="build-box" onShowRemote={() => {}} />
    )

    expect(html).toContain('No local adapter is online')
    expect(html).toContain('build-box')
    expect(html).toContain('View Remote')
  })
})
