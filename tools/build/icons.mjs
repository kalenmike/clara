#!/usr/bin/env node
// Render the Clara app icons from the SVG sources in `apps/web/public`.
//
// The SVGs are the source of truth: the aperture glyph for the app chrome, the
// badge for installable icons, and the smaller cut for favicons. Run this after
// editing any of them, then commit the generated PNGs.
//
//   pnpm task icons
//
// The 1024px `clara-mark.png` also feeds `pnpm task desktop icons` (Tauri) and
// the docs social image, so it stays in `apps/web/public`.

import { copyFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const webPublic = join(root, 'apps', 'web', 'public')
const docsStatic = join(root, 'tools', 'docs', 'static', 'img')

const sources = {
  mark: join(webPublic, 'clara-mark.svg'),
  markDark: join(webPublic, 'clara-mark-dark.svg'),
  badge: join(webPublic, 'clara-mark-badge.svg'),
  maskable: join(webPublic, 'clara-mark-badge-maskable.svg'),
  small: join(webPublic, 'clara-mark-badge-small.svg'),
}

/** @type {{ source: keyof typeof sources; output: string; size: number }[]} */
const rasters = [
  { source: 'small', output: join(webPublic, 'favicon.png'), size: 64 },
  { source: 'maskable', output: join(webPublic, 'apple-touch-icon.png'), size: 180 },
  { source: 'badge', output: join(webPublic, 'icon-192.png'), size: 192 },
  { source: 'badge', output: join(webPublic, 'icon-512.png'), size: 512 },
  { source: 'maskable', output: join(webPublic, 'icon-512-maskable.png'), size: 512 },
  { source: 'badge', output: join(webPublic, 'clara-mark.png'), size: 1024 },
  { source: 'small', output: join(docsStatic, 'favicon.png'), size: 64 },
  { source: 'badge', output: join(docsStatic, 'clara-mark.png'), size: 1024 },
]

const copies = [
  { source: 'mark', output: join(docsStatic, 'clara-mark.svg') },
  { source: 'markDark', output: join(docsStatic, 'clara-mark-dark.svg') },
]

for (const { source, output, size } of rasters) {
  const svg = readFileSync(sources[source])
  // Rasterize the SVG larger than the requested size so small favicons keep
  // clean edges when the browser scales them down.
  await sharp(svg, { density: 288 })
    .resize(size, size, { fit: 'contain' })
    .png({ compressionLevel: 9 })
    .toFile(output)
  console.log(`icons: ${output.replace(`${root}/`, '')} (${size}px)`)
}

for (const { source, output } of copies) {
  copyFileSync(sources[source], output)
  console.log(`icons: ${output.replace(`${root}/`, '')}`)
}
