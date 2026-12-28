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
  return observeScroll(openScrollFollow(), bottom).state
}

describe('scroll follow', () => {
  it('starts following without moving on the opening position', () => {
    const result = observeScroll(openScrollFollow(), bottom)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(false)
  })

  it('keeps following content appended below a pinned view', () => {
    const grown = { ...bottom, scrollHeight: 900 }
    const result = observeScroll(openAtBottom(), grown)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(true)
  })

  it('stops following when the reader scrolls up', () => {
    const result = observeScroll(openAtBottom(), older)
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('does not move an unpinned view when content grows', () => {
    const away = observeScroll(openAtBottom(), older).state
    const result = observeScroll(away, { ...older, scrollHeight: 900 })
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('resumes following when the reader scrolls back to the bottom', () => {
    const away = observeScroll(openAtBottom(), older).state
    const result = observeScroll(away, bottom)
    expect(result.state.following).toBe(true)
    expect(result.maintain).toBe(false)
  })

  it('does not resume because a shrinking view was clamped to the bottom', () => {
    const away = observeScroll(openAtBottom(), older).state
    const result = observeScroll(away, { scrollTop: 400, scrollHeight: 600, clientHeight: 200 })
    expect(result.state.following).toBe(false)
    expect(result.maintain).toBe(false)
  })

  it('does not mistake a programmatic move to the bottom for reader intent', () => {
    let state = beginProgrammaticScroll(unpinScrollFollow(openAtBottom()))
    state = observeScroll(state, older).state
    const landed = observeScroll(state, bottom)
    expect(landed.state.following).toBe(false)
    expect(landed.maintain).toBe(false)

    state = endProgrammaticScroll(landed.state)
    state = observeScroll(state, bottom).state
    expect(state.following).toBe(false)
    state = observeScroll(state, older).state
    expect(state.following).toBe(false)
    state = observeScroll(state, bottom).state
    expect(state.following).toBe(true)
  })

  it('keeps following after being unpinned when the explicit end action pins', () => {
    const away = observeScroll(openAtBottom(), older).state
    const pinned = pinScrollFollow(beginProgrammaticScroll(away))
    expect(pinned.following).toBe(true)
    expect(pinned.programmatic).toBe(false)
    expect(observeScroll(pinned, { ...bottom, scrollHeight: 950 }).maintain).toBe(true)
  })

  it('does not infer intent while leaving following', () => {
    const away = unpinScrollFollow(openAtBottom())
    expect(observeScroll(away, bottom).state.following).toBe(false)
  })
})
