import { describe, expect, it } from 'vitest'
import { sidePanelOpenForLayout } from './side-panel-open'

describe('sidePanelOpenForLayout', () => {
  it('keeps an open or closed panel on the docked layout', () => {
    expect(sidePanelOpenForLayout(true, true)).toBe(true)
    expect(sidePanelOpenForLayout(false, true)).toBe(false)
  })

  it('closes an open panel when the width shrinks below the docked layout', () => {
    expect(sidePanelOpenForLayout(true, false)).toBe(false)
    expect(sidePanelOpenForLayout(false, false)).toBe(false)
  })
})
