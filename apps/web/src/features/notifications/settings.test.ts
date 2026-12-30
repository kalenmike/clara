import { describe, expect, it } from 'vitest'
import { ATTENTION_KINDS } from './attention'
import {
  DEFAULT_SOUND_VOLUME,
  allAttentionSoundKinds,
  simplifiedAttentionSoundPatch,
} from './settings'

describe('allAttentionSoundKinds', () => {
  it('enables every Attention state', () => {
    const kinds = allAttentionSoundKinds(true)
    expect(Object.keys(kinds).sort()).toEqual([...ATTENTION_KINDS].sort())
    for (const kind of ATTENTION_KINDS) expect(kinds[kind]).toBe(true)
  })

  it('disables every Attention state', () => {
    const kinds = allAttentionSoundKinds(false)
    for (const kind of ATTENTION_KINDS) expect(kinds[kind]).toBe(false)
  })

  it('returns a fresh object each time', () => {
    expect(allAttentionSoundKinds(true)).not.toBe(allAttentionSoundKinds(true))
  })
})

describe('simplifiedAttentionSoundPatch', () => {
  it('enables every Attention state and restores the default volume', () => {
    const patch = simplifiedAttentionSoundPatch(true)
    expect(patch.sounds).toBe(true)
    expect(patch.volume).toBe(DEFAULT_SOUND_VOLUME)
    for (const kind of ATTENTION_KINDS) expect(patch.soundKinds?.[kind]).toBe(true)
  })

  it('mutes every Attention state without touching the volume', () => {
    const patch = simplifiedAttentionSoundPatch(false)
    expect(patch.sounds).toBe(false)
    expect(patch).not.toHaveProperty('volume')
    for (const kind of ATTENTION_KINDS) expect(patch.soundKinds?.[kind]).toBe(false)
  })
})
