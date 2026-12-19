/**
 * Contract for `./toggle-accent.ts`.
 *
 * The feature-switch accent rule must be a pure function
 * `toggleTrackClasses(state, stopped)` returning the Tailwind track classes for
 * a switch:
 *
 * - `stopped = false` reproduces today's appearance: an enabled (`on`) switch
 *   is green.
 * - `stopped = true` renders the enabled (`on`) switch red, while `off` keeps
 *   the existing neutral/disabled track in both cases.
 * - It depends only on its arguments: no latch on the stopped flag, no
 *   mutation of the caller's toggle state.
 *
 * Criteria 4–8 in the record are human gates; they have no automated test.
 */
import { describe, expect, it } from 'vitest'
import { cn } from '@clara/ui/lib/utils'
import { toggleTrackClasses } from './toggle-accent.ts'

const GREEN = /bg-emerald-\d{3}/
const RED = /bg-red-\d{3}/
const NEUTRAL = /bg-muted/
const SHORTHAND = /(?:^|\s)data-(?:checked|unchecked):/
const EXPLICIT_STATE = /(?:^|\s)data-\[state=(?:checked|unchecked)\]:/

const tokens = (classes: string): string[] => classes.split(/\s+/)

describe('feature switch accent rule', () => {
  it('criterion 1: while connections are on, the toggle accent rule yields the green enabled accent for an enabled toggle and leaves a disabled toggle on the existing disabled accent', () => {
    const enabledRunning = toggleTrackClasses('on', false)
    expect(enabledRunning).toMatch(GREEN)
    expect(enabledRunning).not.toMatch(RED)

    const disabledRunning = toggleTrackClasses('off', false)
    expect(disabledRunning).toMatch(NEUTRAL)
    expect(disabledRunning).not.toMatch(GREEN)
    expect(disabledRunning).not.toMatch(RED)
  })

  it('criterion 2: while connections are off, the same toggle accent rule yields the red stopped accent for an enabled toggle and leaves a disabled toggle on the existing disabled accent', () => {
    const enabledStopped = toggleTrackClasses('on', true)
    expect(enabledStopped).toMatch(RED)
    expect(enabledStopped).not.toMatch(GREEN)

    const disabledStopped = toggleTrackClasses('off', true)
    expect(disabledStopped).toMatch(NEUTRAL)
    expect(disabledStopped).not.toMatch(RED)
    expect(disabledStopped).not.toMatch(GREEN)
    expect(disabledStopped).toBe(toggleTrackClasses('off', false))
  })

  it('criterion 3: crossing the stop/start boundary changes only the accent: a toggle’s enabled value is untouched, so starting again restores green on exactly the toggles that were enabled before Stop', () => {
    const features = [
      { name: 'opencode', enabled: true },
      { name: 'local', enabled: false },
      { name: 'relay', enabled: true },
      { name: 'push', enabled: false },
    ] as const

    const accentFor = (enabled: boolean, stopped: boolean): string =>
      toggleTrackClasses(enabled ? 'on' : 'off', stopped)

    const beforeStop = features.map((feature) => accentFor(feature.enabled, false))
    const whileStopped = features.map((feature) => accentFor(feature.enabled, true))

    features.forEach((feature, index) => {
      if (feature.enabled) {
        // Enabled switches are the only ones whose accent changes.
        expect(whileStopped[index]).toMatch(RED)
        expect(whileStopped[index]).not.toBe(beforeStop[index])
      } else {
        expect(whileStopped[index]).toBe(beforeStop[index])
      }
    })

    // Starting again restores the exact pre-stop accents, with no toggle clicked.
    const afterStart = features.map((feature) => accentFor(feature.enabled, false))
    expect(afterStart).toEqual(beforeStop)

    // The accent rule never rewrites the enabled value it was given.
    expect(features.map((feature) => feature.enabled)).toEqual([true, false, true, false])
  })
})

describe('switch track class emission', () => {
  it('uses explicit data-state variants and never the data-checked/data-unchecked shorthand', () => {
    const expected = [
      ['off', false, 'data-[state=unchecked]:bg-muted border-border'],
      ['off', true, 'data-[state=unchecked]:bg-muted border-border'],
      ['pending', false, 'data-[state=checked]:bg-amber-500 border-amber-500'],
      ['pending', true, 'data-[state=checked]:bg-amber-500 border-amber-500'],
      ['on', false, 'data-[state=checked]:bg-emerald-600 border-emerald-600'],
      ['on', true, 'data-[state=checked]:bg-red-600 border-red-600'],
    ] as const

    for (const [state, stopped, classes] of expected) {
      expect(toggleTrackClasses(state, stopped)).toBe(classes)
      expect(classes).toMatch(EXPLICIT_STATE)
      expect(classes).not.toMatch(SHORTHAND)
    }
  })

  it('overrides the Switch root state colors and border through cn/twMerge', () => {
    // Relevant subset of the Switch root defaults: border width/color and the
    // checked/unchecked backgrounds.
    const root =
      'border border-transparent data-[state=checked]:bg-primary data-[state=unchecked]:bg-input dark:data-[state=unchecked]:bg-input/80'

    const off = tokens(cn(root, toggleTrackClasses('off', false)))
    expect(off).toContain('data-[state=unchecked]:bg-muted')
    expect(off).not.toContain('data-[state=unchecked]:bg-input')
    expect(off).toContain('data-[state=checked]:bg-primary')
    expect(off).toContain('border-border')
    expect(off).not.toContain('border-transparent')

    const on = tokens(cn(root, toggleTrackClasses('on', false)))
    expect(on).toContain('data-[state=checked]:bg-emerald-600')
    expect(on).not.toContain('data-[state=checked]:bg-primary')
    expect(on).toContain('data-[state=unchecked]:bg-input')
    expect(on).toContain('border-emerald-600')
    expect(on).not.toContain('border-transparent')

    const stopped = tokens(cn(root, toggleTrackClasses('on', true)))
    expect(stopped).toContain('data-[state=checked]:bg-red-600')
    expect(stopped).not.toContain('data-[state=checked]:bg-primary')
    expect(stopped).not.toContain('data-[state=checked]:bg-emerald-600')
    expect(stopped).toContain('border-red-600')
    expect(stopped).not.toContain('border-transparent')
  })
})
