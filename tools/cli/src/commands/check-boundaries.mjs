import { readFileSync, readdirSync, statSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root as defaultRoot } from '../lib/router.mjs'
import { SURFACE_UI_DEPENDENCY_PATTERNS, UI_SURFACE_ROOTS } from '../lib/ui-surfaces.mjs'

/**
 * Residual source boundary checks that are not dependency graph edges.
 *
 * `dependency-cruiser.config.mjs` owns import graph rules:
 * - harness SDK containment
 * - client SDK, SDK React, example, and TUI allowed/forbidden imports
 * - relative imports into app source
 * - static imports of the Cloudflare deployment feature
 *
 * This script keeps the non-graph checks:
 * - package.json dependency declarations (dependency-cruiser only sees imports)
 * - the OpenCode `/api/` string-literal guard
 * - the Cloudflare feature literal path guard for dynamic/non-static paths
 * - the `node:` protocol guard for the two SDK surfaces that allow Node built-ins
 */

const roots = ['apps', 'packages', 'tools', 'examples']
const skippedDirs = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.git',
  '.turbo',
  '.wrangler',
  '.docusaurus',
  'src-tauri',
])

const harnessSdkRules = [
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

const forbiddenManifestDependencies = [
  {
    packageRoot: 'packages/client/sdk',
    forbidden: [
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
    ],
  },
  {
    // React is an optional peer for the `./react` entry only.
    packageRoot: 'packages/client/sdk-onboarding',
    forbidden: [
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
    ],
  },
  {
    packageRoot: 'packages/client/sdk-react',
    forbidden: [
      /^@tauri-apps\//,
      /^@opencode\/client$/,
      /^@anthropic-ai\/claude-agent-sdk$/,
      /^@earendil-works\/pi-coding-agent$/,
      /^@clara\/hub-server$/,
      /^@clara\/engine$/,
      /^@clara\/adapter-/,
    ],
  },
  ...UI_SURFACE_ROOTS.map((packageRoot) => ({
    packageRoot,
    forbidden: SURFACE_UI_DEPENDENCY_PATTERNS,
  })),
]

const cloudflareFeaturePattern = /features\/cloudflare-deployment\/(?!loader\.(?:ts|tsx))/
const cloudflareFeatureRoots = [
  'apps/hub/server/src/features/cloudflare-deployment',
  'packages/panel/src/features/cloudflare-deployment',
]

const bareNodeProtocolRoots = ['examples/minimal-tui/src', 'apps/tui/src']

const opencodeApiDirectories = [
  'apps/hub/server/src/api/routes',
  'apps/hub/server/src/harness',
  'apps/hub/server/src/push',
]

let violations = []
let currentRoot = defaultRoot

function normalize(path) {
  return path.split(sep).join('/')
}

function isAllowed(path, allowed) {
  return allowed.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
}

function isSourceFile(path) {
  return /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)
}

function isInside(path, root) {
  return path === root || path.startsWith(`${root}/`)
}

function staticImportSpecifiers(source) {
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

function checkCloudflareLiteral(relativePath, source) {
  const normalized = normalize(relativePath)
  if (!isSourceFile(normalized)) return
  if (cloudflareFeatureRoots.some((root) => isInside(normalized, root))) return
  if (normalized.split('/').includes('test')) return
  if (cloudflareFeaturePattern.test(`${normalized}\n${source}`)) {
    violations.push(`${normalized} imports the Cloudflare deployment feature outside its loader`)
  }
}

function readManifest(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function checkHarnessManifest(path, relativePath) {
  if (!path.endsWith('package.json')) return
  const normalized = normalize(relativePath)
  for (const rule of harnessSdkRules) {
    if (isAllowed(normalized, rule.allowed)) continue
    const manifest = readManifest(path)
    if (!manifest) continue
    for (const section of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ]) {
      if (manifest[section]?.[rule.specifier]) {
        violations.push(`${normalized} depends on ${rule.specifier}`)
      }
    }
  }
}

function checkPackageManifest(path, relativePath) {
  if (!path.endsWith('package.json')) return
  const normalized = normalize(relativePath)
  for (const rule of forbiddenManifestDependencies) {
    if (!isInside(normalized, rule.packageRoot)) continue
    const manifest = readManifest(path)
    if (!manifest) continue
    for (const section of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ]) {
      for (const name of Object.keys(manifest[section] ?? {})) {
        if (rule.forbidden.some((pattern) => pattern.test(name))) {
          violations.push(`${normalized} depends on ${name}`)
        }
      }
    }
  }
}

function checkBareNodeProtocol(relativePath, source) {
  const normalized = normalize(relativePath)
  if (!isSourceFile(normalized)) return
  if (!bareNodeProtocolRoots.some((root) => isInside(normalized, root))) return
  for (const specifier of staticImportSpecifiers(source)) {
    if (!specifier.startsWith('node:') && isBuiltin(specifier)) {
      // dependency-cruiser normalizes node: built-ins to bare canonical names,
      // so the node:-only rule needs this residual check.
      violations.push(`${normalized} imports bare Node built-in ${specifier}`)
    }
  }
}

function walk(directory) {
  for (const entry of readdirSync(directory)) {
    if (skippedDirs.has(entry)) continue
    const path = join(directory, entry)
    const stat = statSync(path)
    if (stat.isDirectory()) {
      walk(path)
      continue
    }
    const relativePath = relative(currentRoot, path)
    const source = isSourceFile(path) ? readFileSync(path, 'utf8') : ''
    checkCloudflareLiteral(relativePath, source)
    checkHarnessManifest(path, relativePath)
    checkPackageManifest(path, relativePath)
    checkBareNodeProtocol(relativePath, source)
  }
}

export function findResidualViolations(rootOverride = defaultRoot) {
  violations = []
  currentRoot = rootOverride

  for (const directory of roots) {
    try {
      walk(join(rootOverride, directory))
    } catch {
      // A workspace may not exist in every checkout.
    }
  }

  for (const relativePath of opencodeApiDirectories) {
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
  const found = findResidualViolations()
  if (found.length > 0) {
    console.error('Source boundary violations:')
    for (const violation of found) console.error(`  ${violation}`)
    process.exit(1)
  }
  console.log('Source boundaries are clean.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
