// The complete allowlist of development actions. Every entry delegates to an
// existing task or installed command; nothing here accepts a free-form command.

const SERVICE_NAMES = ['engine', 'lab', 'panel', 'web']
const RELEASE_CHANNELS = ['cli', 'desktop', 'tui', 'all']
const ADAPTER_KINDS = ['opencode', 'claude', 'pi', 'antigravity', 'codex']
const BUMP_LEVELS = ['patch', 'minor', 'major']
const SHARED_MODES = ['auto', 'all', 'selected']
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

export class ActionInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ActionInputError'
  }
}

function options(values, labels = {}) {
  return values.map((value) => ({ value, label: labels[value] ?? value }))
}

const serviceParam = {
  name: 'service',
  label: 'Service',
  type: 'select',
  options: options(SERVICE_NAMES, { engine: 'Engine', lab: 'Lab', panel: 'Panel', web: 'Web' }),
  default: 'engine',
  required: true,
}

const bumpParam = {
  name: 'bump',
  label: 'Version bump',
  type: 'select',
  options: options(BUMP_LEVELS),
  default: 'patch',
  required: true,
}

const versionParam = {
  name: 'version',
  label: 'Exact version (optional)',
  type: 'version',
  default: '',
  placeholder: '1.2.3',
  help: 'Overrides the bump level. Leave empty to bump instead.',
}

function pnpm(args) {
  return { command: 'pnpm', args }
}

function clara(args) {
  return { command: 'clara', args }
}

function scopedServiceArgs(verb) {
  return (params) => ['services', params.service, verb]
}

function releaseSpec(prefix, params, { preview = false } = {}) {
  const args = [...prefix]
  if (params.version) args.push('--version', params.version)
  else args.push(params.bump)
  if (preview) args.push('--dry-run')
  return pnpm(args)
}

function adapterReleaseSpec(params, { preview = false } = {}) {
  const args = ['task', 'release', 'adapters']
  if (params.kind !== 'all') args.push(params.kind)
  if (params.version) args.push('--version', params.version)
  else args.push(params.bump)
  if (params.shared === 'all') args.push('--yes')
  else if (params.shared === 'selected') args.push('--shared=selected')
  if (preview) args.push('--dry-run')
  return pnpm(args)
}

const ACTIONS = [
  {
    id: 'clara.start',
    group: 'Clara',
    label: 'Start Clara',
    description: 'Start the installed Clara stack.',
    effect: 'local',
    confirmation: 'none',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => clara(['start']),
    effects: 'Starts the installed hub stack using its saved composition.',
  },
  {
    id: 'clara.stop',
    group: 'Clara',
    label: 'Stop Clara',
    description: 'Stop the installed Clara stack.',
    effect: 'local',
    confirmation: 'confirm',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => clara(['stop']),
    effects: 'Stops the running hub and every managed service.',
  },
  {
    id: 'clara.restart',
    group: 'Clara',
    label: 'Restart Clara',
    description: 'Restart the installed Clara stack.',
    effect: 'local',
    confirmation: 'confirm',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => clara(['restart']),
    effects: 'Stops and starts the installed hub stack.',
  },
  ...[
    ['start', 'Start', 'none', 'Start and enable this Clara service at boot.'],
    ['stop', 'Stop', 'confirm', 'Stop and disable this Clara service at boot.'],
    ['restart', 'Restart', 'confirm', 'Restart this Clara service.'],
  ].map(([verb, Verb, confirmation, effects]) => ({
    id: `clara.service.${verb}`,
    group: 'Clara',
    label: `${Verb} service`,
    description: `${Verb} one installed Clara service.`,
    effect: 'local',
    confirmation,
    cancellable: false,
    runMode: 'job',
    params: [serviceParam],
    command: (params) => clara(scopedServiceArgs(verb)(params)),
    effects,
  })),
  {
    id: 'build.changed',
    group: 'Build & install',
    label: 'Build changed packages',
    description: 'Build only workspace packages affected by this branch.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['build:changed']),
    effects: 'Builds affected workspace packages with Turborepo.',
  },
  {
    id: 'build.force',
    group: 'Build & install',
    label: 'Rebuild everything',
    description: 'Build every workspace package with a fresh cache entry.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['build:force']),
    effects: 'Force-rebuilds every workspace package.',
  },
  {
    id: 'adapters.build',
    group: 'Build & install',
    label: 'Build adapters',
    description: 'Build host adapter artifacts into dist/adapters.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['build:adapters']),
    effects: 'Builds adapter artifacts for the local dev registry.',
  },
  {
    id: 'hub.binary',
    group: 'Build & install',
    label: 'Build hub binary',
    description: 'Build the embedded-panel Bun hub executable.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['hub:binary']),
    effects: 'Builds the Bun executable for the hub service.',
  },
  {
    id: 'cli.reinstall',
    group: 'Build & install',
    label: 'Reinstall CLI',
    description: 'Build the packaged command, stop the stack, install it, and start again.',
    effect: 'install',
    confirmation: 'confirm',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'cli', 'reinstall']),
    effects: 'Replaces the installed clara command and restarts the installed stack.',
  },
  {
    id: 'desktop.reinstall',
    group: 'Build & install',
    label: 'Reinstall desktop',
    description: 'Build and install the desktop app (Linux).',
    effect: 'install',
    confirmation: 'confirm',
    cancellable: false,
    runMode: 'job',
    platforms: ['linux'],
    params: [
      {
        name: 'host',
        label: 'Build on this host instead of Docker',
        type: 'boolean',
        default: false,
      },
    ],
    command: (params) => pnpm(['task', 'desktop', 'reinstall', ...(params.host ? ['--host'] : [])]),
    effects: 'Replaces the installed desktop app. The default builds Linux bundles in Docker.',
  },
  {
    id: 'tui.reinstall',
    group: 'Build & install',
    label: 'Reinstall TUI',
    description: 'Build, stop, install, and restart the terminal client.',
    effect: 'install',
    confirmation: 'confirm',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'tui', 'reinstall']),
    effects: 'Replaces the installed terminal client.',
  },
  {
    id: 'registry.start',
    group: 'Dev registry',
    label: 'Start registry',
    description: 'Serve the existing signed local dev store.',
    effect: 'local',
    confirmation: 'none',
    cancellable: false,
    runMode: 'service',
    serviceID: 'dev-registry',
    params: [],
    command: () => pnpm(['task', 'registry']),
    effects: 'Starts a console-managed dev registry server and keeps it running.',
  },
  {
    id: 'registry.startBuild',
    group: 'Dev registry',
    label: 'Rebuild & serve',
    description: 'Build host test releases into the dev store, then serve it.',
    effect: 'local',
    confirmation: 'confirm',
    cancellable: true,
    runMode: 'job',
    followUp: 'registry.start',
    params: [],
    command: () => pnpm(['task', 'registry', '--build-only', 'all']),
    effects:
      'Rebuilds the local dev store as a job, then starts a console-managed registry server.',
  },
  {
    id: 'registry.rebuild',
    group: 'Dev registry',
    label: 'Rebuild store',
    description: 'Build host test releases into the dev store without starting a server.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'registry', '--build-only', 'all']),
    effects: 'Refreshes the signed local dev store; does not commit, tag, push, or deploy.',
  },
  {
    id: 'registry.stop',
    group: 'Dev registry',
    label: 'Stop registry',
    description: 'Stop the dev registry process started by this console.',
    effect: 'local',
    confirmation: 'none',
    cancellable: false,
    runMode: 'service',
    serviceID: 'dev-registry',
    params: [],
    command: () => ({
      command: null,
      args: [],
      display: 'Stop the console-managed dev registry process',
    }),
    effects: 'Stops only the dev registry process owned by this console.',
  },
  {
    id: 'check.typecheck',
    group: 'Checks',
    label: 'Typecheck',
    description: 'Run tsc -b across the workspace.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['typecheck']),
    effects: 'Runs workspace typechecking.',
  },
  {
    id: 'check.lint',
    group: 'Checks',
    label: 'Lint',
    description: 'Run ESLint across the repository.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['lint']),
    effects: 'Runs ESLint without fixing files.',
  },
  {
    id: 'check.docs',
    group: 'Checks',
    label: 'Check docs',
    description: 'Check guide and internal documentation indexes and links.',
    effect: 'local',
    confirmation: 'none',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['docs:check']),
    effects: 'Checks documentation indexes and links.',
  },
  {
    id: 'check.all',
    group: 'Checks',
    label: 'Run full check',
    description: 'Run the repository check pipeline.',
    effect: 'local',
    confirmation: 'confirm',
    cancellable: true,
    runMode: 'job',
    params: [],
    command: () => pnpm(['check']),
    effects:
      'Runs typecheck, boundaries, lint, formatting, Knip, docs, and tests. It can take several minutes.',
  },
  {
    id: 'deploy.web',
    group: 'Production',
    label: 'Deploy web',
    description: 'Build and deploy the web client to Cloudflare Pages.',
    effect: 'production',
    confirmation: 'preview',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'deploy', 'web']),
    effects: 'Deploys the web client to the production Cloudflare Pages project.',
  },
  {
    id: 'deploy.relay',
    group: 'Production',
    label: 'Deploy relay',
    description: 'Build and deploy the relay Worker and Durable Object.',
    effect: 'production',
    confirmation: 'preview',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'deploy', 'relay']),
    effects: 'Deploys the production Cloudflare relay.',
  },
  {
    id: 'deploy.registry',
    group: 'Production',
    label: 'Deploy registry',
    description: 'Rebuild, verify, and deploy the official registry tree.',
    effect: 'production',
    confirmation: 'preview',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'deploy', 'registry']),
    effects: 'Rebuilds, verifies, and deploys the official registry.',
  },
  {
    id: 'release.create',
    group: 'Production',
    label: 'Release channel',
    description: 'Bump and publish CLI, desktop, TUI, or every channel.',
    effect: 'production',
    confirmation: 'preview',
    previewMode: 'dry-run',
    cancellable: false,
    runMode: 'job',
    params: [
      {
        name: 'channel',
        label: 'Channel',
        type: 'select',
        options: options(RELEASE_CHANNELS, { all: 'All channels' }),
        default: 'cli',
        required: true,
      },
      bumpParam,
      versionParam,
    ],
    command: (params) => releaseSpec(['task', 'release', params.channel], params),
    effects:
      'Commits version bumps, tags, pushes main and the tags, and watches the release workflows.',
  },
  {
    id: 'release.adapters',
    group: 'Production',
    label: 'Release adapters',
    description: 'Bump and dispatch adapter releases.',
    effect: 'production',
    confirmation: 'preview',
    previewMode: 'dry-run',
    cancellable: false,
    runMode: 'job',
    params: [
      {
        name: 'kind',
        label: 'Adapter',
        type: 'select',
        options: options(['all', ...ADAPTER_KINDS], { all: 'All adapters' }),
        default: 'all',
        required: true,
      },
      bumpParam,
      {
        name: 'shared',
        label: 'Shared adapter changes',
        type: 'select',
        options: options(SHARED_MODES, {
          auto: 'Let the CLI decide (fails when shared code changed)',
          all: 'Release all adapters (--yes)',
          selected: 'Keep this selection (--shared=selected)',
        }),
        default: 'auto',
        required: true,
      },
      versionParam,
    ],
    command: (params) => adapterReleaseSpec(params),
    effects: 'Commits, tags, pushes, and dispatches each selected adapter workflow.',
  },
  {
    id: 'release.registry',
    group: 'Production',
    label: 'Dispatch registry workflow',
    description: 'Re-dispatch the registry workflow without creating a release.',
    effect: 'production',
    confirmation: 'preview',
    previewMode: 'dry-run',
    cancellable: false,
    runMode: 'job',
    params: [],
    command: () => pnpm(['task', 'release', 'registry']),
    effects: 'Dispatches the production registry release workflow.',
  },
]

const ACTIONS_BY_ID = new Map(ACTIONS.map((action) => [action.id, action]))

function actionsForPlatform(platform = process.platform) {
  return ACTIONS.filter((action) => !action.platforms || action.platforms.includes(platform))
}

export function getAction(actionID, platform = process.platform) {
  const action = ACTIONS_BY_ID.get(actionID)
  if (!action) return undefined
  if (action.platforms && !action.platforms.includes(platform)) return undefined
  return action
}

export function publicActions(platform = process.platform) {
  return actionsForPlatform(platform).map((action) => ({
    id: action.id,
    group: action.group,
    label: action.label,
    description: action.description,
    effect: action.effect,
    confirmation: action.confirmation,
    cancellable: action.cancellable,
    runMode: action.runMode,
    params: action.params.map((param) => ({ ...param })),
  }))
}

function validateActionParams(action, values) {
  if (action.id === 'release.create' && values.version && values.channel === 'all') {
    throw new ActionInputError('An exact version needs a single channel, not all.')
  }
  if (action.id === 'release.adapters' && values.version && values.kind === 'all') {
    throw new ActionInputError('An exact adapter version needs one adapter kind.')
  }
}

/** Validate input and apply defaults. Unknown keys are rejected. */
export function normalizeParams(action, input = {}) {
  if (input === null || input === undefined) input = {}
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ActionInputError('Action parameters must be a JSON object.')
  }

  const specs = new Map(action.params.map((param) => [param.name, param]))
  for (const key of Object.keys(input)) {
    if (!specs.has(key)) throw new ActionInputError(`Unknown parameter "${key}" for ${action.id}.`)
  }

  const values = {}
  for (const spec of action.params) {
    const raw = input[spec.name]
    if (spec.type === 'boolean') {
      if (raw === undefined) values[spec.name] = spec.default ?? false
      else if (typeof raw !== 'boolean') {
        throw new ActionInputError(`${spec.label} must be true or false.`)
      } else values[spec.name] = raw
      continue
    }

    if (raw !== undefined && typeof raw !== 'string') {
      throw new ActionInputError(`${spec.label} must be a string.`)
    }
    let value = raw === undefined ? (spec.default ?? '') : raw.trim()
    if (spec.type === 'select') {
      if (raw === undefined && spec.default === undefined) {
        throw new ActionInputError(`${spec.label} is required.`)
      }
      if (!spec.options.some((option) => option.value === value)) {
        const allowed = spec.options.map((option) => option.value).join(', ')
        throw new ActionInputError(`${spec.label} must be one of: ${allowed}.`)
      }
    } else if (value.length > 256) {
      throw new ActionInputError(`${spec.label} is too long.`)
    } else if (spec.type === 'version' && value && !SEMVER_PATTERN.test(value)) {
      throw new ActionInputError(`${spec.label} must be a semver such as 1.2.3.`)
    }
    values[spec.name] = value
  }

  validateActionParams(action, values)
  return values
}

/** Build the real command for a validated action. */
export function buildCommand(action, params) {
  return action.command(params)
}

/** Build the read-only command used for a dry-run preview, when supported. */
export function buildPreviewCommand(action, params) {
  if (action.previewMode !== 'dry-run') return null
  if (action.id === 'release.adapters') return adapterReleaseSpec(params, { preview: true })
  if (action.id === 'release.registry') return pnpm(['task', 'release', 'registry', '--dry-run'])
  const prefix = ['task', 'release', params.channel]
  return releaseSpec(prefix, params, { preview: true })
}
