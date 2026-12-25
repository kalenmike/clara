// Run a disposable Linux desktop machine in Docker to test Clara onboarding.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  SANDBOX_NAME,
  SANDBOX_USER,
  SandboxUsageError,
  buildImageArgs,
  createContainerArgs,
  devRegistryConfig,
  devStoreProblem,
  installCommand,
  parseStartArgs,
  registryListenAddress,
  resolveDisplay,
  shellArgs,
  wildcardCookies,
  x11Directory,
} from '../lib/sandbox.mjs'
import { fail, root, run } from '../lib/router.mjs'
import {
  TestReleaseUsageError,
  devStorePaths,
  probeDevRegistry,
  resolveConfiguredDevSource,
} from '../lib/test-release.mjs'
import { readContext } from '../lib/worktree.mjs'

const dockerfile = join(root, 'infra/docker/sandbox.Dockerfile')
const READY_TIMEOUT_MS = 30_000

function guarded(action) {
  return async (args) => {
    try {
      return await action(args)
    } catch (error) {
      if (error instanceof SandboxUsageError || error instanceof TestReleaseUsageError) {
        fail(error.message, error.code)
      }
      throw error
    }
  }
}

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', ...options })
}

function requireDocker(args, label, options) {
  const result = docker(args, options)
  if (result.error || result.status !== 0) {
    fail(`${label}: ${result.error?.message ?? result.stderr.trim()}`)
  }
  return result.stdout.trim()
}

function requireHost() {
  if (process.platform !== 'linux') fail('The sandbox needs a Linux host with an X display.')
  requireDocker(['version'], 'Docker is not available')
}

/** `running`, `exited`, another Docker state, or undefined when absent. */
function containerState() {
  const result = docker([
    'container',
    'ls',
    '--all',
    '--filter',
    `name=^/${SANDBOX_NAME}$`,
    '--format',
    '{{.State}}',
  ])
  if (result.error || result.status !== 0) {
    fail(`Could not list containers: ${result.error?.message ?? result.stderr.trim()}`)
  }
  return result.stdout.trim() || undefined
}

function requireDisplay() {
  const display = resolveDisplay(process.env.DISPLAY)
  if (!existsSync(display.socket)) fail(`There is no X socket at ${display.socket}.`)
  return display
}

/** Copy the display's cookie to the mounted directory, readable by this user only. */
function refreshCookie(display) {
  const listed = spawnSync('xauth', ['nlist', display.host], { encoding: 'utf8' })
  if (listed.error) fail('xauth is not installed. Install it and retry.')
  const cookies = wildcardCookies(listed.stdout)
  if (!cookies) fail(`xauth has no cookie for ${display.host}.`)

  const directory = x11Directory()
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const file = join(directory, 'Xauthority')
  rmSync(file, { force: true })
  writeFileSync(file, '', { mode: 0o600 })
  const merged = spawnSync('xauth', ['-f', file, 'nmerge', '-'], {
    encoding: 'utf8',
    input: cookies,
  })
  if (merged.status !== 0) fail(`Could not write the X cookie: ${merged.stderr.trim()}`)
  return directory
}

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}

/** Prefer this checkout's test release, then the primary checkout's. */
function findDevStore(baseUrl) {
  const checkouts = [...new Set([root, readContext(root).primary.path])]
  const checkout =
    checkouts.find((path) => existsSync(devStorePaths(path, { baseUrl }).storeDir)) ?? root
  return { distDir: join(checkout, 'dist'), ...devStorePaths(checkout, { baseUrl }) }
}

async function resolveDevRegistry() {
  const source = resolveConfiguredDevSource()
  const store = findDevStore(source.baseUrl)
  const tree = join(store.storeDir, 'v1')
  const problem = devStoreProblem({
    install: readJson(join(tree, 'core', 'install.json')),
    hasDesktop: existsSync(join(tree, 'providers', 'clara', 'interfaces', 'desktop')),
    baseUrl: source.baseUrl,
  })
  if (problem) fail(problem)

  // Loopback inside the container is the container, so it serves the store.
  // Any other address reaches the host's own dev registry server.
  if (!source.loopback) {
    const probe = await probeDevRegistry({ host: source.probeHost, port: source.port })
    if (probe.state !== 'serving') {
      fail(
        `Nothing is serving ${source.baseUrl}. Run \`pnpm task release test --serve\` in another terminal.`
      )
    }
  }
  return {
    baseUrl: source.baseUrl,
    storeDir: store.storeDir,
    config: devRegistryConfig(source),
    ...(source.loopback ? { distDir: store.distDir, listen: registryListenAddress(source) } : {}),
  }
}

function writeInContainer(user, path, content) {
  requireDocker(
    [
      'exec',
      '-i',
      '--user',
      user,
      SANDBOX_NAME,
      'sh',
      '-c',
      'umask 077; mkdir -p "$(dirname "$1")" && cat > "$1"',
      'sh',
      path,
    ],
    `Could not write ${path}`,
    { input: content }
  )
}

/** Wait for the user's systemd manager, which `clara setup` installs into. */
async function waitUntilReady() {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    const result = docker([
      'exec',
      '--user',
      SANDBOX_USER,
      SANDBOX_NAME,
      'systemctl',
      '--user',
      'show-environment',
    ])
    if (result.status === 0) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  fail(`The sandbox did not finish booting. Inspect it with \`docker logs ${SANDBOX_NAME}\`.`)
}

function openShell() {
  if (!process.stdin.isTTY) {
    console.log('No terminal attached. Open a shell with `pnpm task sandbox shell`.')
    return
  }
  // The exit status is the last command typed in the shell, not a task failure.
  run('docker', shellArgs())
  console.log(
    'The sandbox is still running. Use `pnpm task sandbox shell` to return or `pnpm task sandbox remove` to delete it.'
  )
}

async function start(args) {
  const options = parseStartArgs(args)
  const display = resolveDisplay(process.env.DISPLAY)
  const registry = options.official ? undefined : await resolveDevRegistry()
  const buildArgs = buildImageArgs({
    // A root host user cannot share its UID with the container's normal user.
    uid: process.getuid?.() || 1000,
    gid: process.getgid?.() || 1000,
    rebuild: options.rebuild,
  })
  const containerArgs = createContainerArgs({
    display,
    x11Dir: x11Directory(),
    ...(registry?.distDir ? { distDir: registry.distDir } : {}),
  })
  const install = installCommand(registry?.baseUrl)

  if (options.dryRun) {
    console.log('Would run:')
    if (options.fresh) console.log(`  docker rm --force --volumes ${SANDBOX_NAME}`)
    console.log(`  docker ${buildArgs.join(' ')} < infra/docker/sandbox.Dockerfile`)
    console.log(`  docker ${containerArgs.join(' ')}`)
    console.log('')
    console.log(`Install command: ${install}`)
    return 0
  }

  requireHost()
  requireDisplay()
  const existing = containerState()
  if (existing && !options.fresh) {
    fail(
      'A sandbox already exists. Open it with `pnpm task sandbox shell`, or replace it with `pnpm task sandbox start --fresh`.'
    )
  }

  const built = docker(buildArgs, {
    input: readFileSync(dockerfile),
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  if (built.status !== 0) fail('Could not build the sandbox image.')

  if (existing) removeContainer()
  refreshCookie(display)
  requireDocker(containerArgs, 'Could not start the sandbox')
  await waitUntilReady()

  if (registry) {
    writeInContainer(
      SANDBOX_USER,
      `/home/${SANDBOX_USER}/.config/clara/config.json`,
      `${JSON.stringify(registry.config, null, 2)}\n`
    )
    if (registry.listen) {
      writeInContainer('root', '/etc/clara-dev-registry.env', `LISTEN=${registry.listen}\n`)
      requireDocker(
        ['exec', SANDBOX_NAME, 'systemctl', 'enable', '--now', 'clara-dev-registry.service'],
        'Could not serve the dev registry'
      )
    }
  }

  console.log('')
  console.log(`Clean Debian 13 machine ready (${registry ? 'dev registry' : 'official release'}).`)
  if (registry) console.log(`  store: ${registry.storeDir}`)
  console.log('')
  console.log('Install Harnesses in the sandbox:')
  console.log('  OpenCode: curl -fsSL https://opencode.ai/v2/install | bash')
  console.log('')
  console.log('Install Clara in the sandbox:')
  console.log(`  ${install}`)
  console.log('')
  openShell()
  return 0
}

async function shell(args) {
  if (args.length > 0) throw new SandboxUsageError('sandbox shell takes no arguments.')
  requireHost()
  const state = containerState()
  if (!state) fail('There is no sandbox. Create one with `pnpm task sandbox start`.')
  refreshCookie(requireDisplay())
  if (state !== 'running') {
    requireDocker(['start', SANDBOX_NAME], 'Could not start the sandbox')
    await waitUntilReady()
  }
  openShell()
  return 0
}

function removeContainer() {
  requireDocker(['rm', '--force', '--volumes', SANDBOX_NAME], 'Could not remove the sandbox')
}

function remove(args) {
  if (args.length > 0) throw new SandboxUsageError('sandbox remove takes no arguments.')
  requireHost()
  const existed = Boolean(containerState())
  if (existed) removeContainer()
  rmSync(x11Directory(), { recursive: true, force: true })
  console.log(existed ? 'Removed the sandbox.' : 'There is no sandbox to remove.')
  return 0
}

export const sandboxCommand = {
  name: 'sandbox',
  summary: 'Test onboarding on a clean Linux machine in Docker, with its windows on this display.',
  examples: [
    'pnpm task sandbox start',
    'pnpm task sandbox start --official --fresh',
    'pnpm task sandbox shell',
    'pnpm task sandbox remove',
  ],
  commands: [
    {
      name: 'start',
      summary: 'Create a clean machine and open a shell in it',
      usage: '[--official] [--fresh] [--rebuild] [--dry-run]',
      options: [
        {
          flags: '--official',
          description: 'Install the published release instead of the local dev registry',
        },
        { flags: '--fresh', description: 'Replace the existing sandbox' },
        { flags: '--rebuild', description: 'Rebuild the image with current Debian packages' },
        { flags: '--dry-run', description: 'Print the Docker commands without running them' },
      ],
      examples: [
        'pnpm task release test && pnpm task sandbox start',
        'pnpm task sandbox start --fresh',
        'pnpm task sandbox start --official',
      ],
      notes: [
        'The default installs the last `pnpm task release test` build; it never builds one.',
        'Programs in the sandbox can see and control other windows on this display. Run only Clara builds in it.',
      ],
      run: guarded(start),
    },
    {
      name: 'shell',
      summary: 'Open another shell, starting the machine if it is stopped',
      run: guarded(shell),
    },
    {
      name: 'remove',
      summary: 'Delete the machine and its X cookie',
      run: guarded(remove),
    },
  ],
}
