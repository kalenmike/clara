// Build and deploy the web client, relay Worker, or signed registry.

import { channelVersion } from '../../../build/version.mjs'
import { root, runPnpm } from '../lib/router.mjs'

const notes = [
  'Web and registry deploy separately; a web deploy does not publish the registry.',
  'Every target builds first: `web` rebuilds only the web client and its dependency graph, `relay` builds the Worker, and `registry` runs `pnpm build:registry` and `pnpm check:registry`.',
  'The registry build needs `CLARA_RELEASE_SIGNING_KEY` and resolves the latest releases.',
  '`pnpm dev:registry` serves a local, unsigned source; never deploy it.',
]

// Each target owns its build and verification steps; the package `deploy`
// scripts only run wrangler. Filter the web build so a deploy does not rebuild
// the whole monorepo.
const targets = {
  web: {
    steps: [['build', '--filter', '@clara/web']],
    deploy: ['--filter', '@clara/web', 'run', 'deploy'],
    // A deploy is a distribution build, so it carries the core channel version
    // rather than the checkout's -dev identity. The web client ships inside the
    // command, so apps/cli owns the version it reports.
    env: () => ({
      CLARA_VERSION: process.env.CLARA_VERSION?.trim() || channelVersion(root, 'core'),
    }),
  },
  relay: {
    steps: [['--filter', '@clara/relay', 'run', 'build']],
    deploy: ['--filter', '@clara/relay', 'run', 'deploy'],
  },
  registry: {
    steps: [['build:registry'], ['check:registry']],
    deploy: ['--filter', '@clara/registry-site', 'run', 'deploy'],
  },
}

function format(args) {
  return `pnpm ${args.join(' ')}`
}

function deploy(name) {
  const target = targets[name]
  return (args) => {
    const dryRun = args.includes('--dry-run')
    const passthrough = args.filter((arg) => arg !== '--dry-run')
    const steps = [...target.steps, [...target.deploy, ...passthrough]]
    const env = target.env?.()

    if (env?.CLARA_VERSION) console.log(`Version: ${env.CLARA_VERSION}`)
    if (dryRun) {
      console.log('Would run:')
      for (const step of steps) console.log(`  ${format(step)}`)
      return 0
    }

    for (const step of steps) {
      console.log(`Running: ${format(step)}`)
      const code = runPnpm(step, env ? { env } : undefined)
      if (code !== 0) {
        console.error(`error: ${format(step)} exited ${code}; stopped before deploying.`)
        return code
      }
    }
    return 0
  }
}

const deployCommand = {
  name: 'deploy',
  group: 'Deploy',
  summary: 'Build then deploy the web client, relay, or signed registry.',
  notes,
  examples: [
    'pnpm task deploy web',
    'pnpm task deploy relay',
    'pnpm task deploy registry',
    'pnpm task deploy web --dry-run',
  ],
  options: [
    { flags: '--dry-run', description: 'Print the build and deploy plan without running it' },
  ],
  commands: [
    {
      name: 'web',
      summary: 'Build and deploy the web client to Cloudflare Pages',
      usage: '[--dry-run] [options]',
      options: [{ flags: '--dry-run', description: 'Print the steps without running them' }],
      run: deploy('web'),
    },
    {
      name: 'relay',
      summary: 'Build and deploy the relay Worker and Durable Object',
      usage: '[--dry-run] [options]',
      options: [{ flags: '--dry-run', description: 'Print the steps without running them' }],
      run: deploy('relay'),
    },
    {
      name: 'registry',
      summary: 'Rebuild, verify, and deploy the signed registry tree',
      usage: '[--dry-run] [options]',
      options: [{ flags: '--dry-run', description: 'Print the steps without running them' }],
      run: deploy('registry'),
    },
  ],
}

export { deployCommand }
