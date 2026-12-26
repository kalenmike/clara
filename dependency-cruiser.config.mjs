import { fileURLToPath } from 'node:url'

/**
 * Source boundary rules for dependency-cruiser.
 *
 * `pnpm check:boundaries` cruises the workspace source trees with this config,
 * then runs `tools/cli/src/commands/check-boundaries.mjs` for the remaining
 * checks that are not dependency graph edges (package.json declarations, the
 * OpenCode `/api/` literal guard, the Cloudflare feature literal path guard,
 * and the `node:` protocol guard).
 *
 * Package specifiers can appear either verbatim when dependency-cruiser could
 * not resolve them, or as their resolved `node_modules` / workspace source
 * path. The helpers below match both forms so the rules do not depend on
 * whether a dependency happens to be installed in a given checkout.
 */

const NODE_MODULES = '(?:^|/)node_modules/'
const PNPM_NODE_MODULES = String.raw`(?:^|/)node_modules/\.pnpm/[^/]+/node_modules/`

const WORKSPACE_PACKAGE_PATHS = {
  '@clara/sdk': 'packages/client/sdk',
  '@clara/hub-server': 'apps/hub/server',
  '@clara/engine': 'apps/engine',
  '@clara/panel': 'packages/panel',
  '@clara/ui': 'packages/ui',
  '@clara/lab': 'packages/lab',
  '@clara/adapter-artifact': 'packages/adapters/artifact',
  '@clara/adapter-install': 'packages/adapters/install',
  '@clara/adapter-runtime': 'packages/adapters/runtime',
  '@clara/adapter-state': 'packages/adapters/state',
  '@clara/adapter-claude': 'apps/adapters/claude',
  '@clara/adapter-opencode': 'apps/adapters/opencode',
  '@clara/adapter-pi': 'apps/adapters/pi',
  '@clara/adapter-antigravity': 'apps/adapters/antigravity',
  '@clara/adapter-codex': 'apps/adapters/codex',
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function packageBoundary(name, { subpaths = true } = {}) {
  const escaped = escapeRegExp(name)
  const direct = subpaths ? String.raw`^${escaped}(?:/|$)` : String.raw`^${escaped}$`
  const installed = String.raw`${NODE_MODULES}${escaped}(?:/|$)`
  const pnpmInstalled = String.raw`${PNPM_NODE_MODULES}${escaped}(?:/|$)`
  const workspace = WORKSPACE_PACKAGE_PATHS[name]
  const workspacePath = workspace ? String.raw`^${escapeRegExp(workspace)}(?:/|$)` : null
  return `(?:${[direct, installed, pnpmInstalled, workspacePath].filter(Boolean).join('|')})`
}

function prefixBoundary(prefix) {
  const escaped = escapeRegExp(prefix)
  const patterns = [
    String.raw`^${escaped}`,
    String.raw`${NODE_MODULES}${escaped}`,
    String.raw`${PNPM_NODE_MODULES}${escaped}`,
  ]
  for (const [name, workspace] of Object.entries(WORKSPACE_PACKAGE_PATHS)) {
    if (name.startsWith(prefix)) {
      patterns.push(String.raw`^${escapeRegExp(workspace)}(?:/|$)`)
    }
  }
  return `(?:${patterns.join('|')})`
}

const ANY_SOURCE = '^(apps|packages|tools|examples)/'

const HARNESS_SDK_RULES = [
  {
    name: 'harness-sdk-opencode-containment',
    prefix: '@opencode/client',
    allowed: 'apps/adapters/opencode',
  },
  {
    name: 'harness-sdk-claude-containment',
    prefix: '@anthropic-ai/claude-agent-sdk',
    allowed: 'apps/adapters/claude',
  },
  {
    // The Pi adapter drives the installed Pi binary over its RPC protocol. It
    // must not embed the Pi SDK, which would pin Clara to one Pi version.
    name: 'harness-sdk-pi-forbidden',
    prefix: '@earendil-works/pi-coding-agent',
    allowed: null,
  },
]

const FORBIDDEN_FOR_SDK = [
  'react',
  'react-dom',
  '@tanstack/',
  '@tauri-apps/',
  '@opencode/client',
  '@anthropic-ai/claude-agent-sdk',
  '@earendil-works/pi-coding-agent',
  '@clara/hub-server',
  '@clara/engine',
  '@clara/adapter-',
  '@clara/panel',
  '@clara/ui',
  '@clara/lab',
]

const FORBIDDEN_FOR_SDK_REACT = [
  '@tauri-apps/',
  '@opencode/client',
  '@anthropic-ai/claude-agent-sdk',
  '@earendil-works/pi-coding-agent',
  '@clara/hub-server',
  '@clara/engine',
  '@clara/adapter-',
]

function forbiddenPackagePatterns(names, { exact = [] } = {}) {
  return names.map((name) => {
    if (name.endsWith('/') || name.endsWith('-')) return prefixBoundary(name)
    if (exact.includes(name)) return packageBoundary(name, { subpaths: false })
    return packageBoundary(name)
  })
}

const forbiddenForSdk = forbiddenPackagePatterns(FORBIDDEN_FOR_SDK, {
  exact: ['react'],
})
const forbiddenForSdkReact = forbiddenPackagePatterns(FORBIDDEN_FOR_SDK_REACT)

const localOrRelativeAllowed = [{ dependencyTypes: ['local'] }, { path: String.raw`^\.{1,2}/` }]

const config = {
  forbidden: [
    ...HARNESS_SDK_RULES.map((rule) => ({
      name: rule.name,
      severity: 'error',
      comment: rule.allowed
        ? `${rule.prefix} may only be imported under ${rule.allowed}.`
        : `${rule.prefix} may not be imported anywhere in this workspace.`,
      from: {
        path: ANY_SOURCE,
        ...(rule.allowed ? { pathNot: String.raw`^${escapeRegExp(rule.allowed)}/` } : {}),
      },
      to: { path: packageBoundary(rule.prefix) },
    })),
    {
      name: 'sdk-forbidden-dependencies',
      severity: 'error',
      comment:
        'The framework-free client SDK may not import React, TanStack, Tauri, harness SDKs, the hub server, the engine, adapters, panel, UI, or Lab source.',
      from: { path: '^packages/client/sdk/' },
      to: { path: forbiddenForSdk },
    },
    {
      name: 'sdk-no-relative-apps',
      severity: 'error',
      comment: 'The client SDK may not reach into app source through relative imports.',
      from: { path: '^packages/client/sdk/' },
      to: { path: String.raw`(^|/)apps/` },
    },
    {
      name: 'sdk-onboarding-forbidden-dependencies',
      severity: 'error',
      comment:
        'Headless onboarding may not import React outside its ./react entry, nor Tauri, harness SDKs, the hub server, the engine, adapters, panel, UI, or Lab source.',
      from: {
        path: '^packages/client/sdk-onboarding/',
        pathNot: String.raw`^packages/client/sdk-onboarding/src/react\.ts$`,
      },
      to: { path: forbiddenForSdk },
    },
    {
      name: 'sdk-onboarding-no-relative-apps',
      severity: 'error',
      comment: 'Headless onboarding may not reach into app source through relative imports.',
      from: { path: '^packages/client/sdk-onboarding/' },
      to: { path: String.raw`(^|/)apps/` },
    },
    {
      name: 'sdk-react-forbidden-dependencies',
      severity: 'error',
      comment:
        'The React SDK bindings may not import Tauri, harness SDKs, the hub server, the engine, or adapters.',
      from: { path: '^packages/client/sdk-react/' },
      to: { path: forbiddenForSdkReact },
    },
    {
      name: 'sdk-react-no-relative-apps',
      severity: 'error',
      comment: 'The React SDK bindings may not reach into app source through relative imports.',
      from: { path: '^packages/client/sdk-react/' },
      to: { path: String.raw`(^|/)apps/` },
    },
    {
      name: 'minimal-client-no-relative-apps',
      severity: 'error',
      comment: 'The minimal client example may not reach into app source.',
      from: { path: '^examples/minimal-client/src/' },
      to: { path: String.raw`(^|/)apps/` },
    },
    {
      name: 'minimal-tui-no-relative-apps',
      severity: 'error',
      comment: 'The minimal terminal example may not reach into app source.',
      from: { path: '^examples/minimal-tui/src/' },
      to: { path: String.raw`(^|/)apps/` },
    },
    {
      name: 'tui-no-foreign-apps',
      severity: 'error',
      comment: 'The terminal app may not reach into another app through relative imports.',
      from: { path: '^apps/tui/' },
      to: { path: String.raw`(^|/)apps/(?!tui(?:/|$))` },
    },
    {
      name: 'cloudflare-feature-isolation',
      severity: 'error',
      comment:
        'The optional Cloudflare deployment feature is isolated behind its loader; outside code and tests may only import loader.ts/loader.tsx.',
      from: {
        path: ANY_SOURCE,
        pathNot: [
          '^apps/hub/server/src/features/cloudflare-deployment/',
          '^packages/panel/src/features/cloudflare-deployment/',
          String.raw`(^|/)test(/|$)`,
        ],
      },
      to: { path: String.raw`(^|/)features/cloudflare-deployment/(?!loader\.tsx?$)` },
    },
  ],
  allowed: [
    {
      comment:
        'The allow-list below applies only to the SDK-only surfaces; every other module is unrestricted by this list (and still checked by the forbidden rules above).',
      from: {
        pathNot: ['^examples/minimal-client/src/', '^examples/minimal-tui/src/', '^apps/tui/src/'],
      },
      to: {},
    },
    {
      comment:
        'TypeScript triple-slash type references are ambient declarations, not imports; the source scanner does not treat them as package imports.',
      from: {},
      to: { dependencyTypes: ['triple-slash-type-reference'] },
    },
    {
      comment:
        'The minimal client example may only import @clara/sdk (including subpaths) and relative files.',
      from: { path: '^examples/minimal-client/src/' },
      to: { path: packageBoundary('@clara/sdk') },
    },
    ...localOrRelativeAllowed.map((to) => ({
      comment: 'The minimal client example may use relative files inside the example.',
      from: { path: '^examples/minimal-client/src/' },
      to,
    })),
    {
      comment:
        'The minimal terminal example may only import @clara/sdk (including subpaths), node:* built-ins, and relative files.',
      from: { path: '^examples/minimal-tui/src/' },
      to: { path: packageBoundary('@clara/sdk') },
    },
    ...localOrRelativeAllowed.map((to) => ({
      comment: 'The minimal terminal example may use relative files inside the example.',
      from: { path: '^examples/minimal-tui/src/' },
      to,
    })),
    {
      comment:
        'The terminal app may only import @clara/sdk, Ink, React, string-width, test helpers, node:* built-ins, and relative files.',
      from: { path: '^apps/tui/src/' },
      to: { path: packageBoundary('@clara/sdk') },
    },
    ...[
      packageBoundary('ink'),
      packageBoundary('react'),
      packageBoundary('string-width', { subpaths: false }),
      packageBoundary('ink-testing-library', { subpaths: false }),
      packageBoundary('vitest', { subpaths: false }),
    ].map((path) => ({
      comment: 'Allowed terminal app dependency.',
      from: { path: '^apps/tui/src/' },
      to: { path },
    })),
    ...localOrRelativeAllowed.map((to) => ({
      comment: 'The terminal app may use relative files inside the app.',
      from: { path: '^apps/tui/src/' },
      to,
    })),
    // dependency-cruiser normalizes node:* specifiers to bare built-in names,
    // so the residual check script rejects bare built-ins for the two
    // SDK-only surfaces that allow node:*.
    {
      comment:
        'The minimal terminal example may use Node built-ins imported with the node: protocol.',
      from: { path: '^examples/minimal-tui/src/' },
      to: { dependencyTypes: ['core'] },
    },
    {
      comment: 'The terminal app may use Node built-ins imported with the node: protocol.',
      from: { path: '^apps/tui/src/' },
      to: { dependencyTypes: ['core'] },
    },
  ],
  allowedSeverity: 'error',
  options: {
    tsConfig: {
      fileName: fileURLToPath(new URL('./tsconfig.base.json', import.meta.url)),
    },
    moduleSystems: ['es6', 'cjs', 'amd', 'tsd'],
    tsPreCompilationDeps: true,
    // node_modules is not in `exclude`: excluding it drops resolved external
    // dependency edges from the cruise. `doNotFollow` keeps those edges while
    // avoiding a full scan of installed packages.
    doNotFollow: {
      path: String.raw`(^|/)node_modules(/|$)`,
      dependencyTypes: ['npm', 'npm-dev', 'npm-optional', 'npm-peer', 'npm-bundled', 'npm-no-pkg'],
    },
    exclude: {
      path: String.raw`(^|/)(dist|build|coverage|\.git|\.turbo|\.wrangler|\.docusaurus|src-tauri)(/|$)`,
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
}

export default config
