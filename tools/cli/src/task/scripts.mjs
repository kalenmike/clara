// Root pnpm scripts that stay outside `pnpm task`.
//
// `pnpm task scripts` renders these grouped tables, and the test suite compares
// the inventory against the root package.json so a script cannot drift between
// the two surfaces. Multi-step workflows moved under `pnpm task` are absent here.
// The `task` entry point itself is the dashboard, not a direct script, so it is
// not part of the inventory.

export const STANDARD_SCRIPTS = {
  dev: 'Web on :5173 and the hub service on :8788',
  'dev:web': 'Web only',
  'dev:console': 'Development console on :5180',
  tui: 'Full-screen terminal client',
  'dev:panel': 'Hub panel only',
  'dev:lab': 'Clara Lab (Vite :5175, lab server :8791)',
  'dev:server': 'Hub service only',
  'dev:relay': 'Local wrangler dev for the Worker/DO',
  'dev:registry': 'Build and serve a local unsigned registry on :8799',
  docs: 'Documentation site on :5176',
  'docs:build': 'Build the documentation site',
  'docs:preview': 'Preview the built documentation site',
  build: 'Build stale workspace packages',
  'build:force': 'Rebuild every workspace package with a fresh cache entry',
  'build:changed': 'Build packages affected by the current branch',
  'build:adapters': 'Build host adapter artifacts under dist/adapters',
  'build:registry': 'Build the signed official registry tree',
  'registry:defaults': 'Bake the official registry URL into generated constants',
  prebuild: 'Refresh the baked registry defaults before a build',
  predev: 'Refresh the baked registry defaults before dev',
  pretest: 'Refresh the baked registry defaults before tests',
  'packages:pack': 'Pack the preview client packages',
  'packages:registry': 'Run the local Verdaccio registry',
  'packages:publish:local': 'Publish a preview client package',
  'cli:build': 'Build the Bun `clara` binary for the host',
  'tui:build': 'Build the terminal client entry',
  'tui:binary': 'Build the Bun `clara-tui` binary for the host',
  'cli:test': 'Packaged command tests',
  'tui:test': 'Terminal client tests',
  'hub:binary': 'Build the embedded-panel Bun hub executable',
  'desktop:dev': 'Desktop window with the Vite desktop mode',
  'desktop:build': 'Native installer for the host OS',
  'desktop:build:app': 'App bundle without installers',
  cli: 'Run the packaged command from source',
  typecheck: 'tsc -b',
  lint: 'ESLint',
  'lint:fix': 'ESLint with --fix',
  format: 'Prettier write',
  'format:check': 'Prettier check',
  test: 'All package tests',
  knip: 'Unused files, exports, and dependencies',
  check: 'typecheck + boundaries + radius + sizing + threads + lint + format + knip + docs + tests',
  'check:boundaries': 'Dependency graph and residual source boundary checks',
  'check:radius': 'Fail if legacy or raw border radius returns to shared surfaces',
  'check:sizing': 'Fail if arbitrary px layout sizes return to the shared UI package',
  'check:threads': 'Fail if Clara conversations return to session naming',
  'check:registry': 'Verify the registry tree: hash chain, signatures, headers',
  'check:security': 'OpenGrep scan for Clara-specific security rules',
  'check:security:rules': 'Validate the OpenGrep rule files',
  'docs:check': 'Check guide and internal doc indexes and links',
  'docs:typecheck': 'Typecheck the documentation site',
  commitlint: 'Lint the last commit message',
  prepare: 'Bake registry defaults and install git hooks',
}

export const STANDARD_SCRIPT_GROUPS = [
  {
    label: 'Develop',
    names: [
      'dev',
      'predev',
      'dev:web',
      'dev:console',
      'tui',
      'dev:panel',
      'dev:lab',
      'dev:server',
      'dev:relay',
      'dev:registry',
      'desktop:dev',
      'cli',
    ],
  },
  {
    label: 'Build',
    names: [
      'build',
      'prebuild',
      'build:force',
      'build:changed',
      'build:adapters',
      'build:registry',
      'registry:defaults',
      'docs:build',
      'cli:build',
      'tui:build',
      'tui:binary',
      'hub:binary',
      'desktop:build',
      'desktop:build:app',
    ],
  },
  {
    label: 'Packages',
    names: ['packages:pack', 'packages:registry', 'packages:publish:local'],
  },
  {
    label: 'Verify',
    names: [
      'typecheck',
      'lint',
      'lint:fix',
      'format',
      'format:check',
      'test',
      'pretest',
      'knip',
      'check',
      'check:boundaries',
      'check:radius',
      'check:sizing',
      'check:threads',
      'check:registry',
      'check:security',
      'check:security:rules',
      'docs:check',
      'docs:typecheck',
      'cli:test',
      'tui:test',
    ],
  },
  {
    label: 'Sites',
    names: ['docs', 'docs:preview'],
  },
  {
    label: 'Git hooks',
    names: ['commitlint', 'prepare'],
  },
]

/** Root scripts retired by the task migration. None may remain in package.json. */
export const MIGRATED_SCRIPTS = [
  'deploy:web',
  'deploy:relay',
  'registry:deploy',
  'adapters:release',
  'desktop:build:docker',
  'desktop:build:release',
  'desktop:install',
  'desktop:uninstall',
  'desktop:icons',
  'icons',
  'hub:headless',
  'cli:install',
  'cli:uninstall',
  'cli:smoke',
  'adapters:build',
  'registry:build',
  'registry:check',
  'registry:dev',
]

/** Old name to replacement for scripts that were only renamed. */
export const RENAMED_SCRIPTS = {
  'adapters:build': 'build:adapters',
  'registry:build': 'build:registry',
  'registry:check': 'check:registry',
  'registry:dev': 'dev:registry',
}

/**
 * Sections rendered by `pnpm task scripts`. An optional group name or prefix
 * filters the list; an unknown filter returns no sections so the caller can
 * explain the available groups.
 */
export function standardScriptSections(filter) {
  const needle = filter?.toLowerCase()
  const groups = needle
    ? STANDARD_SCRIPT_GROUPS.filter((group) => group.label.toLowerCase().startsWith(needle))
    : STANDARD_SCRIPT_GROUPS

  return groups.map((group) => ({
    label: group.label,
    items: group.names.map((name) => ({ name, description: STANDARD_SCRIPTS[name] })),
  }))
}
