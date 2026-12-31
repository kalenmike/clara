import { describe, expect, it } from 'vitest'
import { createRenderer } from '../public/render.js'

describe('renderer wiring', () => {
  it('creates the renderer and exposes the action row builder', () => {
    const renderer = createRenderer({ app: {}, dom: {} })
    expect(typeof renderer.buildActionRow).toBe('function')
    expect(typeof renderer.buildActionBand).toBe('function')
  })
})
