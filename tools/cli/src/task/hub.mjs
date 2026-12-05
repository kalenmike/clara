// Build the headless hub archive and its install helpers.

import { runPnpm } from '../lib/router.mjs'

function hubHeadless(args) {
  return runPnpm(['--filter', '@clara/hub-server', 'run', 'headless', ...args])
}

const hubCommand = {
  name: 'hub',
  group: 'Hub',
  summary: 'Build artifacts from the hub service.',
  notes: [
    '`headless` reuses the Bun build and writes the archive and install helpers under `dist/headless`.',
  ],
  examples: ['pnpm task hub headless', 'pnpm task hub headless --target bun-linux-x64'],
  commands: [
    {
      name: 'headless',
      summary: 'Build a headless hub archive and install helpers',
      usage: '[--target <bun-target>] [--no-archive]',
      options: [
        { flags: '--target <bun-target>', description: 'Bun target to build' },
        { flags: '--no-archive', description: 'Write the staged files without archiving' },
      ],
      examples: [
        'pnpm task hub headless',
        'pnpm task hub headless --target bun-linux-x64',
        'pnpm task hub headless --no-archive',
      ],
      run: hubHeadless,
    },
  ],
}

export { hubCommand }
