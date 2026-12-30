import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { saveUiSize } from '@clara/ui/lib/ui-size'
import { useUiSize } from './use-ui-size'

function Probe() {
  const { size } = useUiSize()
  return <span>{size}</span>
}

afterEach(() => saveUiSize('default'))

describe('useUiSize', () => {
  it('reads the current interface size', () => {
    expect(renderToStaticMarkup(<Probe />)).toContain('default')

    saveUiSize('large')
    expect(renderToStaticMarkup(<Probe />)).toContain('large')
  })
})
