// Regenerate the PWA, desktop, and docs icons from the SVG sources.

import { join } from 'node:path'
import { root, runNode } from '../lib/router.mjs'

function iconsRun(args) {
  return runNode(join(root, 'tools/build/icons.mjs'), args)
}

const iconsCommand = {
  name: 'icons',
  group: 'Artifacts',
  summary: 'Regenerate the PWA, desktop, and docs icons from SVG.',
  usage: '[options]',
  notes: ['Run `pnpm task desktop icons` after this when the Tauri icon set should change.'],
  examples: ['pnpm task icons'],
  run: iconsRun,
}

export { iconsCommand }
