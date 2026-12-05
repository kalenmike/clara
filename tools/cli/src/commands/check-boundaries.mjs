import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root as defaultRoot } from '../lib/router.mjs'

/**
 * Harness SDKs may only appear inside their own adapter. Adding a third
 * harness means adding one rule here, not loosening an existing one.
 */
const rules = [
  {
    specifier: '@opencode/client',
    allowed: ['apps/adapters/opencode'],
  },
  {
    specifier: '@anthropic-ai/claude-agent-sdk',
    allowed: ['apps/adapters/claude'],
  },
  {
    // The Pi adapter drives the installed Pi binary over its RPC protocol. It
    // must not embed the Pi SDK, which would pin Clara to one Pi version.
    specifier: '@earendil-works/pi-coding-agent',
    allowed: [],
  },
]

const forbiddenForSdk = [
  /^react$/,
  /^react-dom(\/|$)/,
  /^@tanstack\//,
  /^@tauri-apps\//,
  /^@opencode\/client$/,
  /^@anthropic-ai\/claude-agent-sdk$/,
  /^@earendil-works\/pi-coding-agent$/,
  /^@clara\/hub-server$/,
  /^@clara\/engine$/,
  /^@clara\/adapter-/,
  /^@clara\/panel$/,
  /^@clara\/ui(\/|$)/,
  /^@clara\/lab(\/|$)/,
]

const forbiddenForSdkReact = [
  /^@tauri-apps\//,
  /^@opencode\/client$/,
  /^@anthropic-ai\/claude-agent-sdk$/,
  /^@earendil-works\/pi-coding-agent$/,
  /^@clara\/hub-server$/,
  /^@clara\/engine$/,
  /^@clara\/adapter-/,
]

const packageRules = [
  {
    packageRoot: 'packages/client/sdk',
    include: /\.(?:[cm]?[jt]s|[jt]sx)$/,
    forbidden: forbiddenForSdk,
    forbidRelativeApps: true,
  },
  {
    packageRoot: 'packages/client/sdk-react',
    include: /\.(?:[cm]?[jt]s|[jt]sx)$/,
    forbidden: forbiddenForSdkReact,
    forbidRelativeApps: true,
  },
  {
    packageRoot: 'examples/minimal-client',
    include: /src\/.*\.(?:[cm]?[jt]s|[jt]sx)$/,
    allowed: [/^@clara\/sdk(\/|$)/, /^\.{1,2}\//],
    forbidRelativeApps: true,
  },
  {
    // The terminal example sits on the SDK plus Node built-ins. It must not
    // reach into a lower-level Clara package or app source directly.
    packageRoot: 'examples/minimal-tui',
    include: /src\/.*\.(?:[cm]?[jt]s|[jt]sx)$/,
    allowed: [/^@clara\/sdk(\/|$)/, /^node:/, /^\.{1,2}\//],
    forbidRelativeApps: true,
  },
  {
    // The TUI is a client surface like the web app. It reads Clara through the
    // SDK, never through a harness SDK, the hub server, or another app.
    packageRoot: 'apps/tui',
    include: /src\/.*\.(?:[cm]?[jt]s|[jt]sx)$/,
    allowed: [
      /^@clara\/sdk(\/|$)/,
      /^ink(\/|$)/,
      /^react(\/|$)/,
      /^string-width$/,
      /^ink-testing-library$/,
      /^vitest$/,
      /^node:/,
      /^\.{1,2}\//,
    ],
    forbidRelativeApps: true,
  },
]

const roots = ['apps', 'packages', 'tools', 'examples']
const skippedDirs = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.turbo'])

const cloudflareFeaturePattern = /features\/cloudflare-deployment\/(?!loader\.(?:ts|tsx))/
const cloudflareFeatureRoots = [
  'apps/hub/server/src/features/cloudflare-deployment',
  'packages/panel/src/features/cloudflare-deployment',
]

function isAllowed(path, allowed) {
  return allowed.some((prefix) => path === prefix || path.startsWith(`${prefix}${sep}`))
}

function normalize(path) {
  return path.split(sep).join('/')
}

function importPattern(specifier) {
  const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `(?:from\\s+['"]${escaped}['"]|import\\s*\\(\\s*['"]${escaped}['"]|require\\s*\\(\\s*['"]${escaped}['"]\\s*\\))`
  )
}

function importSpecifiers(source) {
  const found = []
  const pattern =
    /(?:from\s+['"]([^'"]+)['"]|import\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\))/g
  let match
  while ((match = pattern.exec(source))) {
    const specifier = match[1] ?? match[2] ?? match[3] ?? match[4]
    if (specifier) found.push(specifier)
  }
  return found
}

function checkSource(path, relativePath, specifier) {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) return
  const source = readFileSync(path, 'utf8')
  if (importPattern(specifier).test(source)) {
    violations.push(`${normalize(relativePath)} imports ${specifier}`)
  }
}

function checkCloudflareIsolation(path, relativePath) {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) return
  const inFeature = cloudflareFeatureRoots.some(
    (prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}${sep}`)
  )
  const inTest = relativePath.split(sep).includes('test')
  if (inFeature || inTest) return

  const source = readFileSync(path, 'utf8')
  if (cloudflareFeaturePattern.test(normalize(relativePath + '\n' + source))) {
    violations.push(
      `${normalize(relativePath)} imports the Cloudflare deployment feature outside its loader`
    )
  }
}

function checkManifest(path, relativePath, specifier) {
  if (!path.endsWith('package.json')) return
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return
  }
  for (const section of [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    if (manifest[section]?.[specifier]) {
      violations.push(`${normalize(relativePath)} depends on ${specifier}`)
    }
  }
}

function checkPackageRule(path, relativePath, rule) {
  const normalized = normalize(relativePath)
  if (normalized !== rule.packageRoot && !normalized.startsWith(`${rule.packageRoot}/`)) return

  const source = readFileSync(path, 'utf8')
  if (path.endsWith('package.json') && rule.forbidden) {
    let manifest
    try {
      manifest = JSON.parse(source)
    } catch {
      return
    }
    for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const name of Object.keys(manifest[section] ?? {})) {
        if (rule.forbidden.some((pattern) => pattern.test(name))) {
          violations.push(`${normalized} depends on ${name}`)
        }
      }
    }
  }

  if (rule.include && !rule.include.test(normalized)) return

  for (const specifier of importSpecifiers(source)) {
    if (rule.allowed) {
      if (rule.allowed.some((pattern) => pattern.test(specifier))) continue
      violations.push(`${normalized} imports ${specifier}`)
      continue
    }
    if (rule.forbidden.some((pattern) => pattern.test(specifier))) {
      violations.push(`${normalized} imports ${specifier}`)
    }
    if (rule.forbidRelativeApps && specifier.startsWith('.')) {
      const target = normalize(resolve(path, '..', specifier))
      if (target.includes('/apps/') || target.startsWith('apps/')) {
        violations.push(`${normalized} imports ${specifier}`)
      }
    }
  }
}

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    if (skippedDirs.has(entry)) continue
    const path = join(directory, entry)
    const stat = statSync(path)
    const relativePath = relative(currentRoot, path)
    if (stat.isDirectory()) {
      walk(path)
      continue
    }
    checkCloudflareIsolation(path, relativePath)
    for (const rule of rules) {
      if (isAllowed(relativePath, rule.allowed)) continue
      checkSource(path, relativePath, rule.specifier)
      checkManifest(path, relativePath, rule.specifier)
    }
    for (const rule of packageRules) checkPackageRule(path, relativePath, rule)
  }
}

let violations = []
let currentRoot = defaultRoot

export function findBoundaryViolations(rootOverride = defaultRoot) {
  violations = []
  currentRoot = rootOverride

  for (const directory of roots) {
    try {
      walk(join(rootOverride, directory))
    } catch {
      // A workspace may not exist in every checkout.
    }
  }

  for (const relativePath of [
    'apps/hub/server/src/api/routes',
    'apps/hub/server/src/harness',
    'apps/hub/server/src/push',
  ]) {
    const directory = join(rootOverride, relativePath)
    try {
      const files = readdirSync(directory)
      for (const file of files) {
        if (!file.endsWith('.ts')) continue
        const source = readFileSync(join(directory, file), 'utf8')
        if (/['"`]\/api\//.test(source)) {
          violations.push(`${relativePath}/${file} contains an OpenCode /api/ path`)
        }
      }
    } catch {
      // The directory may not exist in every checkout.
    }
  }

  return violations
}

function main() {
  const found = findBoundaryViolations()
  if (found.length > 0) {
    console.error('Source boundary violations:')
    for (const violation of found) console.error(`  ${violation}`)
    process.exit(1)
  }
  console.log('Source boundaries are clean.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
