import { describe, expect, it } from 'vitest'
import {
  beginProgrammaticScroll,
  endProgrammaticScroll,
  observeScroll,
  openScrollFollow,
  pinScrollFollow,
  unpinScrollFollow,
  type ScrollFollowState,
  type ScrollMetrics,
} from './scroll-follow'

const bottom: ScrollMetrics = { scrollTop: 600, scrollHeight: 800, clientHeight: 200 }
const older: ScrollMetrics = { scrollTop: 300, scrollHeight: 800, clientHeight: 200 }

function openAtBottom(): ScrollFollowState {
  return observeScroll(openScrollFollow(), bottom, false).state
}

describe('scroll follow', () => {
  it('starts following without moving on the opening position', () => {
    const result = observeScroll(openScrollFollow(), bottom, false)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(false)
  })

  it('keeps following content appended below a pinned view', () => {
    const grown = { ...bottom, scrollHeight: 900 }
    const result = observeScroll(openAtBottom(), grown, false)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(true)
  })

  it('stops following when the reader scrolls up', () => {
    const result = observeScroll(openAtBottom(), older, false)
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('does not move an unpinned view when content grows', () => {
    const away = observeScroll(openAtBottom(), older, false).state
    const result = observeScroll(away, { ...older, scrollHeight: 900 }, false)
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('resumes following when the reader scrolls back to the bottom', () => {
    const away = observeScroll(openAtBottom(), older, false).state
    const result = observeScroll(away, bottom, false)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(false)
  })

  it('does not resume because a shrinking view was clamped to the bottom', () => {
    const away = observeScroll(openAtBottom(), older, false).state
    const result = observeScroll(
      away,
      { scrollTop: 400, scrollHeight: 600, clientHeight: 200 },
      false
    )
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('does not mistake a programmatic move to the bottom for reader intent', () => {
    let state = beginProgrammaticScroll(unpinScrollFollow(openAtBottom()))
    state = observeScroll(state, older, false).state
    const landed = observeScroll(state, bottom, false)
    expect(landed.state.following).toBe(false)
    expect(landed.maintain).toBe(false)

    state = endProgrammaticScroll(landed.state)
    state = observeScroll(state, bottom, false).state
    expect(state.following).toBe(false)
    state = observeScroll(state, older, false).state
    expect(state.following).toBe(false)
    state = observeScroll(state, bottom, false).state
    expect(state.following).toBe(true)
  })

  it('keeps following after being unpinned when the explicit end action pins', () => {
    const away = observeScroll(openAtBottom(), older, false).state
    const pinned = pinScrollFollow(beginProgrammaticScroll(away))
    expect(pinned.following).toBe(true)
    expect(pinned.programmatic).toBe(false)
    expect(observeScroll(pinned, { ...bottom, scrollHeight: 950 }, false).maintain).toBe(true)
  })

  it('does not infer intent while leaving following', () => {
    const away = unpinScrollFollow(openAtBottom())
    expect(observeScroll(away, bottom, false).state.following).toBe(false)
  })

  it('stops when the reader scrolls up while content grows', () => {
    const result = observeScroll(openAtBottom(), { ...older, scrollHeight: 900 }, true)
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('stays released while content keeps growing', () => {
    let state = observeScroll(openAtBottom(), { ...older, scrollHeight: 900 }, true).state
    for (const scrollHeight of [1000, 1100, 1200]) {
      const result = observeScroll(state, { ...older, scrollHeight }, true)
      expect(result.state.following).toBe(false)
      expect(result.maintain).toBe(false)
      state = result.state
    }
  })

  it('resumes when the reader reaches the bottom while content grows', () => {
    const away = observeScroll(openAtBottom(), older, true).state
    const landed = { scrollTop: 700, scrollHeight: 900, clientHeight: 200 }
    expect(observeScroll(away, landed, true).state.following).toBe(true)
  })

  it('resumes at the painted end when newer output has not been shown yet', () => {
    const away = observeScroll(openAtBottom(), older, true).state
    const landed = { ...bottom, scrollHeight: 860 }
    const result = observeScroll(away, landed, true, 600)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(true)
    expect(observeScroll(away, landed, false, 600).state.following).toBe(false)
  })

  it('does not resume just short of the bottom', () => {
    const away = observeScroll(openAtBottom(), older, true).state
    const short = { scrollTop: 690, scrollHeight: 900, clientHeight: 200 }
    expect(observeScroll(away, short, true).state.following).toBe(false)
  })

  it('keeps following when the layout alone moves the view up', () => {
    const moved = { scrollTop: 550, scrollHeight: 850, clientHeight: 200 }
    const result = observeScroll(openAtBottom(), moved, false)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(true)
  })

  it('does not resume on a shrink clamp while the reader is active', () => {
    const away = observeScroll(openAtBottom(), older, true).state
    const clamped = { scrollTop: 200, scrollHeight: 400, clientHeight: 200 }
    expect(observeScroll(away, clamped, true).state.following).toBe(false)
  })
})
