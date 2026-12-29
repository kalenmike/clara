// Pure helpers for `pnpm task sandbox`: a disposable Linux desktop machine in
// Docker for testing onboarding. The command handlers own every side effect.

import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { DEFAULT_REGISTRY_URL } from '../generated/official-url.mjs'

export const SANDBOX_NAME = 'clara-sandbox'
const SANDBOX_IMAGE = 'clara-sandbox'
export const SANDBOX_USER = 'dev'

const OFFICIAL_INSTALL_URL = DEFAULT_REGISTRY_URL.replace(/\/v1$/, '/install')

const X11_MOUNT = '/opt/clara-sandbox-x11'

export class SandboxUsageError extends Error {
  constructor(message, code = 2) {
    super(message)
    this.name = 'SandboxUsageError'
    this.code = code
  }
}

export function parseStartArgs(args) {
  try {
    const { values } = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        official: { type: 'boolean', default: false },
        fresh: { type: 'boolean', default: false },
        rebuild: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
      },
    })
    return {
      official: values.official,
      fresh: values.fresh,
      rebuild: values.rebuild,
      dryRun: values['dry-run'],
    }
  } catch (error) {
    throw new SandboxUsageError(
      `sandbox start: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/** Resolve `$DISPLAY` to the one local X socket the container may use. */
export function resolveDisplay(value) {
  const display = value?.trim()
  if (!display) {
    throw new SandboxUsageError(
      'DISPLAY is not set. Run this from a terminal in your desktop session.',
      1
    )
  }
  const match = /^(?:unix)?:(\d+)(?:\.\d+)?$/.exec(display)
  if (!match) {
    throw new SandboxUsageError(
      `DISPLAY=${display} is not a local X display. Forwarded and remote displays are not supported.`,
      1
    )
  }
  return { host: display, container: `:${match[1]}`, socket: `/tmp/.X11-unix/X${match[1]}` }
}

/**
 * Rewrite `xauth nlist` output to the wildcard address family, so the cookie
 * matches inside a container whose hostname differs from the host's.
 */
export function wildcardCookies(nlist) {
  return nlist
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => `ffff${line.slice(4)}\n`)
    .join('')
}

export function x11Directory(env = process.env) {
  const runtime = env.XDG_RUNTIME_DIR?.trim()
  if (!runtime) throw new SandboxUsageError('XDG_RUNTIME_DIR is not set.', 1)
  return join(runtime, 'clara-sandbox')
}

export function buildImageArgs({ uid, gid, rebuild = false }) {
  return [
    'build',
    '--tag',
    SANDBOX_IMAGE,
    '--build-arg',
    `SANDBOX_UID=${uid}`,
    '--build-arg',
    `SANDBOX_GID=${gid}`,
    ...(rebuild ? ['--pull', '--no-cache'] : []),
    '-',
  ]
}

/** `distDir` is mounted only for a dev registry the container serves itself. */
export function createContainerArgs({ display, x11Dir, distDir }) {
  return [
    'run',
    '--detach',
    '--name',
    SANDBOX_NAME,
    '--hostname',
    SANDBOX_NAME,
    // systemd as PID 1 needs its own writable cgroup tree, not --privileged.
    '--cgroupns',
    'private',
    '--security-opt',
    'writable-cgroups=true',
    '--tmpfs',
    '/run',
    '--tmpfs',
    '/run/lock',
    '--shm-size',
    '1g',
    '--env',
    `DISPLAY=${display.container}`,
    '--env',
    `XAUTHORITY=${X11_MOUNT}/Xauthority`,
    '--mount',
    `type=bind,source=${x11Dir},target=${X11_MOUNT},readonly`,
    '--mount',
    `type=bind,source=${display.socket},target=${display.socket},readonly`,
    ...(distDir ? ['--mount', `type=bind,source=${distDir},target=/mnt/clara-dist,readonly`] : []),
    SANDBOX_IMAGE,
  ]
}

export function shellArgs() {
  return [
    'exec',
    '-it',
    '--user',
    SANDBOX_USER,
    '--env',
    `USER=${SANDBOX_USER}`,
    '--workdir',
    `/home/${SANDBOX_USER}`,
    SANDBOX_NAME,
    'bash',
    '--login',
  ]
}

/**
 * The registry config a dev sandbox starts with. The installer script only
 * selects the command; the desktop app and adapters resolve through this file.
 */
export function devRegistryConfig(devSource) {
  const { publicKey, priority, trusted } = devSource.source
  if (!publicKey) {
    throw new SandboxUsageError(
      'The dev registry source has no public key. Run `pnpm task registry --build` or `pnpm task release test` first.',
      1
    )
  }
  return {
    schemaVersion: 1,
    registries: {
      official: { url: DEFAULT_REGISTRY_URL, priority: 100, trusted: true, enabled: true },
      dev: {
        url: devSource.baseUrl,
        priority: priority ?? 1000,
        trusted: trusted ?? true,
        enabled: true,
        publicKey,
      },
    },
  }
}

/** The address BusyBox listens on inside the container for a loopback URL. */
export function registryListenAddress(devSource) {
  return devSource.bindHost.includes(':')
    ? `[${devSource.bindHost}]:${devSource.port}`
    : `${devSource.bindHost}:${devSource.port}`
}

/** Explain why a dev store cannot onboard a machine, or return undefined. */
export function devStoreProblem({ install, hasDesktop, baseUrl }) {
  const rebuild =
    'Run `pnpm task registry --build` or `pnpm task release test` to build it, or use `--official`.'
  if (!install) return `The dev registry has no Clara command. ${rebuild}`
  if (!hasDesktop) {
    return `The dev registry has no desktop app. ${rebuild}`
  }
  const urls = Object.values(install.artifacts ?? {}).map((artifact) => artifact.url)
  if (urls.length === 0 || !urls.every((url) => String(url).startsWith(`${baseUrl}/`))) {
    return `The dev registry was built for a different URL than ${baseUrl}. ${rebuild}`
  }
  return undefined
}

export function installCommand(baseUrl) {
  return `curl -fsSL ${baseUrl ? `${baseUrl}/install` : OFFICIAL_INSTALL_URL} | sh`
}
