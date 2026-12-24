import { describe, expect, it } from 'vitest'
import { withStar } from '@/features/chat/use-thread-stars'

describe('withStar', () => {
  const stars = { threadID: 't1', messageIDs: ['a', 'b'] }

  it('changes one star and keeps the others', () => {
    expect(withStar(stars, 'c', true).messageIDs).toEqual(['a', 'b', 'c'])
    expect(withStar(stars, 'a', false).messageIDs).toEqual(['b'])
  })

  it('never lists a message twice', () => {
    expect(withStar(stars, 'a', true).messageIDs).toEqual(['b', 'a'])
  })
})
