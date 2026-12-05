// Deploy the web client, relay Worker, or signed registry.

import { runPnpm } from '../lib/router.mjs'

const notes = [
  'Web and registry deploy separately; a web deploy does not publish the registry.',
  'Run `pnpm build:registry` and `pnpm check:registry` before `pnpm task deploy registry`.',
  'The registry build needs `CLARA_RELEASE_SIGNING_KEY`.',
  '`pnpm dev:registry` serves a local, unsigned source; never deploy it.',
]

function deploy(filter) {
  return (args) => runPnpm(['--filter', filter, 'run', 'deploy', ...args])
}

const deployCommand = {
  name: 'deploy',
  group: 'Deploy',
  summary: 'Deploy the web client, relay, or signed registry.',
  notes,
  examples: ['pnpm task deploy web', 'pnpm task deploy relay', 'pnpm task deploy registry'],
  commands: [
    {
      name: 'web',
      summary: 'Deploy the web client to Cloudflare Pages',
      usage: '[options]',
      run: deploy('@clara/web'),
    },
    {
      name: 'relay',
      summary: 'Deploy the relay Worker and Durable Object',
      usage: '[options]',
      run: deploy('@clara/relay'),
    },
    {
      name: 'registry',
      summary: 'Deploy the signed registry tree to Cloudflare Pages',
      usage: '[options]',
      run: deploy('@clara/registry-site'),
    },
  ],
}

export { deployCommand }
