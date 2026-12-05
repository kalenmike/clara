// Root pnpm scripts that stay outside `pnpm task`.
//
// The dashboard renders these grouped tables, and the test suite compares the
// inventory against the root package.json so a script cannot drift between the
// two surfaces. Multi-step workflows moved under `pnpm task` are absent here.

export const STANDARD_SCRIPTS = {
  dev: 'Web on :5173 and the hub service on :8788',
  'dev:web': 'Web only',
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
  'packages:pack': 'Pack the preview client packages',
  'packages:registry': 'Run the local Verdaccio registry',
  'packages:publish:local': 'Publish a preview client package',
  'cli:build': 'Build the Bun `clara` binary for the host',
  'tui:build': 'Build the terminal client entry',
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
  check: 'typecheck + boundaries + lint + format + knip + docs + tests',
  'check:boundaries': 'Fail if a harness SDK escapes its adapter package',
  'check:registry': 'Verify the registry tree: hash chain, signatures, headers',
  'docs:check': 'Check guide and internal doc indexes and links',
  'docs:typecheck': 'Typecheck the documentation site',
  commitlint: 'Lint the last commit message',
  prepare: 'Install git hooks with husky',
  task: 'This dashboard',
}

export const STANDARD_SCRIPT_GROUPS = [
  {
    label: 'Dev servers',
    names: [
      'dev',
      'dev:web',
      'tui',
      'dev:panel',
      'dev:lab',
      'dev:server',
      'dev:relay',
      'dev:registry',
      'docs',
      'docs:build',
      'docs:preview',
    ],
  },
  {
    label: 'Build',
    names: [
      'build',
      'build:force',
      'build:changed',
      'build:adapters',
      'build:registry',
      'packages:pack',
      'packages:registry',
      'packages:publish:local',
      'cli:build',
      'tui:build',
      'hub:binary',
      'desktop:dev',
      'desktop:build',
      'desktop:build:app',
      'cli',
    ],
  },
  {
    label: 'Quality',
    names: [
      'typecheck',
      'lint',
      'lint:fix',
      'format',
      'format:check',
      'test',
      'knip',
      'check',
      'check:boundaries',
      'check:registry',
      'docs:check',
      'docs:typecheck',
      'commitlint',
      'prepare',
      'cli:test',
      'tui:test',
    ],
  },
  {
    label: 'Task',
    names: ['task'],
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

/** Sections rendered in the `pnpm task` dashboard. */
export function standardScriptSections() {
  return STANDARD_SCRIPT_GROUPS.map((group) => ({
    label: group.label,
    items: group.names.map((name) => ({ name, description: STANDARD_SCRIPTS[name] })),
  }))
}
