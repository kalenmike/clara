import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MatrixRain } from '@/components/start/matrix-rain'

describe('MatrixRain', () => {
  it('renders a non-selectable, non-draggable canvas', () => {
    const html = renderToStaticMarkup(<MatrixRain enabled />)

    expect(html).toContain('select-none')
    expect(html).toContain('draggable="false"')
    expect(html).toContain('-webkit-user-drag:none')
  })

  it('renders nothing when disabled', () => {
    expect(renderToStaticMarkup(<MatrixRain enabled={false} />)).toBe('')
  })
})
