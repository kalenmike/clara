import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RunningLocalNoDevice, RunningLocalUnavailable } from './running-machine-states'

describe('Running machine states', () => {
  it('explains how to make Local available and can switch to Remote', () => {
    const html = renderToStaticMarkup(<RunningLocalUnavailable onShowRemote={() => {}} />)

    expect(html).toContain('Local machine unavailable')
    expect(html).toContain('Clara Desktop')
    expect(html).toContain('hub host')
    expect(html).toContain('loopback')
    expect(html).toContain('View Remote')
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
