// Build and deploy the web client, relay Worker, or signed registry.

import { spawnSync } from 'node:child_process'
import { channelVersion } from '../../../build/version.mjs'
import { fail, root, runPnpm } from '../lib/router.mjs'

const PASS_SIGNING_KEY_ENTRY = 'clara/signing-key'

const notes = [
  'Web and registry deploy separately; a web deploy does not publish the registry.',
  'Every target builds first: `web` rebuilds only the web client and its dependency graph, `relay` builds the Worker, and `registry` runs `pnpm build:registry` and `pnpm check:registry`.',
  `The registry build signs with \`CLARA_RELEASE_SIGNING_KEY\`; when it is unset, \`pnpm task deploy registry\` reads it from \`pass ${PASS_SIGNING_KEY_ENTRY}\`.`,
  '`pnpm dev:registry` serves a local, unsigned source; never deploy it.',
]

/**
 * Resolve the registry signing key from the environment, falling back to the
 * local password store. Never log the resolved value.
 */
export function resolveRegistrySigningKey(env = process.env, runPass = defaultRunPass) {
  const explicit = env.CLARA_RELEASE_SIGNING_KEY?.trim()
  if (explicit) return explicit

  const result = runPass(env)
  if (result.error) {
    if (result.error.code === 'ENOENT') {
      fail(
        `CLARA_RELEASE_SIGNING_KEY is not set and pass is not installed. Install pass and store the key at ${PASS_SIGNING_KEY_ENTRY}, or set CLARA_RELEASE_SIGNING_KEY.`
      )
    }
    fail(
      `CLARA_RELEASE_SIGNING_KEY is not set and pass ${PASS_SIGNING_KEY_ENTRY} could not run: ${result.error.message}.`
    )
  }
  if (result.status !== 0) {
    const detail = result.stderr?.trim()
    fail(
      `CLARA_RELEASE_SIGNING_KEY is not set and pass ${PASS_SIGNING_KEY_ENTRY} failed${detail ? `: ${detail}` : ''}. Make sure you are logged in to pass, or set CLARA_RELEASE_SIGNING_KEY.`
    )
  }
  const key = result.stdout?.trim()
  if (!key) {
    fail(
      `CLARA_RELEASE_SIGNING_KEY is not set and pass ${PASS_SIGNING_KEY_ENTRY} returned an empty value.`
    )
  }
  return key
}

function defaultRunPass(env) {
  return spawnSync('pass', [PASS_SIGNING_KEY_ENTRY], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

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
    env: ({ dryRun }) =>
      dryRun ? undefined : { CLARA_RELEASE_SIGNING_KEY: resolveRegistrySigningKey() },
    deployEnv: false,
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
    const env = target.env?.({ dryRun })

    if (env?.CLARA_VERSION) console.log(`Version: ${env.CLARA_VERSION}`)
    if (dryRun) {
      console.log('Would run:')
      for (const step of steps) console.log(`  ${format(step)}`)
      return 0
    }

    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index]
      const isDeploy = index === steps.length - 1
      const stepEnv = isDeploy && target.deployEnv === false ? undefined : env
      console.log(`Running: ${format(step)}`)
      const code = runPnpm(step, stepEnv ? { env: stepEnv } : undefined)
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
