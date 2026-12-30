import { describe, expect, it } from 'vitest'
import {
  iconLabel,
  iconsInSource,
  readIconCatalog,
  renderIconCatalog,
  scanIconImports,
} from '../../../scripts/icon-catalog.mjs'

describe('UI kit icon catalogue scanner', () => {
  it('collects canonical names from named and aliased value imports', () => {
    const source = `
      import { BellIcon, GearSixIcon as SettingsIcon, type Icon } from '@phosphor-icons/react'
      import type { IconWeight } from '@phosphor-icons/react'
      import { IconContext } from '@phosphor-icons/react'
    `

    expect(iconsInSource('example.tsx', source)).toEqual(['BellIcon', 'GearSixIcon'])
  })

  it.each([
    ['a namespace import', "import * as icons from '@phosphor-icons/react'"],
    ['a default import', "import icons from '@phosphor-icons/react'"],
    ['a star re-export', "export * from '@phosphor-icons/react'"],
    ['a dynamic import', "const icons = import('@phosphor-icons/react')"],
    ['a subpath import', "import { BellIcon } from '@phosphor-icons/react/dist/csr/Bell'"],
  ])('rejects %s so icons cannot silently disappear from the catalogue', (_label, source) => {
    expect(() => iconsInSource('example.tsx', source)).toThrow(/unsupported|Unsupported/)
  })

  it('turns canonical names into readable labels', () => {
    expect(iconLabel('GearSixIcon')).toBe('Gear Six')
    expect(iconLabel('QrCodeIcon')).toBe('Qr Code')
  })

  it('keeps the checked-in catalogue current with production imports', () => {
    const icons = scanIconImports()
    const checkedIn = readIconCatalog()

    expect(icons.size).toBeGreaterThan(0)
    expect(checkedIn).toBe(renderIconCatalog(icons))
  })

  it('covers every production surface and sorted names', () => {
    const icons = scanIconImports()
    const sources = new Set([...icons.values()].flat())
    const names = [...icons.keys()]

    expect(sources).toEqual(new Set(['shared', 'web', 'panel', 'lab']))
    expect(names).toEqual([...names].sort())
  })
})
