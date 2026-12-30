import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repositoryRoot = fileURLToPath(new URL('../../..', import.meta.url))
const generatedPath = join(repositoryRoot, 'apps/web/src/dev/ui-kit/icon-catalog.generated.ts')
const packageName = '@phosphor-icons/react'

/**
 * Production source roots whose Phosphor imports make up the UI kit catalogue.
 * Shared UI comes first so an icon used there is labelled as shared before a
 * surface that also happens to import it.
 */
export const iconSources = [
  { id: 'shared', root: 'packages/ui/src' },
  { id: 'web', root: 'apps/web/src' },
  { id: 'panel', root: 'packages/panel/src' },
  { id: 'lab', root: 'packages/lab/src' },
]

const sourceOrder = new Map(iconSources.map((source, index) => [source.id, index]))
const scriptExtensions = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'])
const ignoredDirectories = new Set(['__mocks__', '__tests__', 'dev', 'test', 'tests'])
const ignoredFile = /\.(?:test|spec|demo|stories)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/

function isIconName(name) {
  return name !== 'Icon' && name.endsWith('Icon')
}

function assertSupportedSource(name) {
  if (name === packageName) return
  if (name.startsWith(`${packageName}/`)) {
    throw new Error(
      `Unsupported subpath import "${name}". Import icons from "${packageName}" so the UI kit can catalogue them.`
    )
  }
}

function isPackageSpecifier(name) {
  return name === packageName || name.startsWith(`${packageName}/`)
}

/**
 * Collect canonical Phosphor icon exports from one module. Only value imports
 * count: type-only imports, IconContext, and other non-icon exports are ignored.
 * Star, default, and dynamic imports fail because they hide the icon identity
 * from the generated catalogue.
 */
export function iconsInSource(fileName, sourceText) {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith('.tsx') || fileName.endsWith('.jsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  )
  const icons = new Set()
  const failures = []

  function addNamedBindings(namedBindings, isTypeOnly) {
    if (namedBindings === undefined || isTypeOnly) return
    if (ts.isNamespaceImport(namedBindings)) {
      failures.push('namespace import')
      return
    }
    for (const element of namedBindings.elements) {
      if (element.isTypeOnly) continue
      const imported = element.propertyName?.text ?? element.name.text
      if (isIconName(imported)) icons.add(imported)
    }
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text
      if (isPackageSpecifier(specifier)) {
        assertSupportedSource(specifier)
        const clause = node.importClause
        if (clause !== undefined && !clause.isTypeOnly) {
          if (clause.name !== undefined) failures.push('default import')
          const bindings = clause.namedBindings
          if (bindings !== undefined) {
            if (ts.isNamedImports(bindings)) {
              addNamedBindings(bindings, false)
            } else {
              failures.push('namespace import')
            }
          }
        }
      }
    }

    if (ts.isExportDeclaration(node)) {
      const specifier =
        node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)
          ? node.moduleSpecifier.text
          : null
      if (specifier !== null && isPackageSpecifier(specifier)) {
        assertSupportedSource(specifier)
        if (!node.isTypeOnly) {
          if (node.exportClause === undefined) {
            failures.push('star re-export')
          } else if (ts.isNamespaceExport(node.exportClause)) {
            failures.push('namespace re-export')
          } else {
            addNamedBindings(node.exportClause, false)
          }
        }
      }
    }

    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      isPackageSpecifier(node.arguments[0].text)
    ) {
      failures.push('dynamic import')
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)

  if (failures.length > 0) {
    throw new Error(
      `${fileName} uses an unsupported ${[...new Set(failures)].join(', ')} from ${packageName}. Use named imports so the icon catalogue stays complete.`
    )
  }

  return [...icons]
}

function walkSourceFiles(root, files = []) {
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  )) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) walkSourceFiles(path, files)
    } else if (
      entry.isFile() &&
      scriptExtensions.has(extname(entry.name)) &&
      !ignoredFile.test(entry.name)
    ) {
      files.push(path)
    }
  }
  return files
}

/**
 * Scan production imports in the shared UI, web, panel, and lab surfaces.
 * Returns a name-to-sources map sorted by canonical export name.
 */
export function scanIconImports(root = repositoryRoot) {
  const icons = new Map()
  for (const source of iconSources) {
    const sourceRoot = join(root, source.root)
    for (const file of walkSourceFiles(sourceRoot)) {
      const names = iconsInSource(
        relative(root, file).split(sep).join('/'),
        readFileSync(file, 'utf8')
      )
      for (const name of names) {
        const surfaces = icons.get(name) ?? new Set()
        surfaces.add(source.id)
        icons.set(name, surfaces)
      }
    }
  }

  return new Map(
    [...icons.entries()]
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([name, surfaces]) => [
        name,
        [...surfaces].sort((left, right) => sourceOrder.get(left) - sourceOrder.get(right)),
      ])
  )
}

export function iconLabel(name) {
  return name
    .replace(/Icon$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
}

export function renderIconCatalog(icons) {
  const names = [...icons.keys()]
  if (names.length === 0) throw new Error('No Phosphor icons were found in production sources.')

  const imports = names.map((name) => `  ${name},`).join('\n')
  const entries = names
    .map((name) => {
      const sources = `[${icons
        .get(name)
        .map((source) => `'${source}'`)
        .join(', ')}]`
      return `  {\n    name: '${name}',\n    label: '${iconLabel(name)}',\n    Icon: ${name},\n    sources: ${sources},\n  },`
    })
    .join('\n')

  return `// Generated by \`pnpm --filter @clara/web icons:catalog\`; do not edit directly.
import {
${imports}
} from '${packageName}'
import type { Icon as PhosphorIcon } from '${packageName}'

export type IconSource = 'shared' | 'web' | 'panel' | 'lab'

export const ICON_SOURCES = [
  'shared',
  'web',
  'panel',
  'lab',
] as const satisfies readonly IconSource[]

export type IconCatalogEntry = {
  name: string
  label: string
  Icon: PhosphorIcon
  sources: readonly IconSource[]
}

export const ICON_CATALOG: readonly IconCatalogEntry[] = [
${entries}
]
`
}

export function readIconCatalog() {
  return existsSync(generatedPath) ? readFileSync(generatedPath, 'utf8') : ''
}

function run() {
  const check = process.argv.includes('--check')
  const icons = scanIconImports()
  const next = renderIconCatalog(icons)
  const current = readIconCatalog()

  if (check) {
    if (current !== next) {
      console.error(
        'The UI kit icon catalogue is stale. Run `pnpm --filter @clara/web icons:catalog` and commit the result.'
      )
      process.exitCode = 1
      return
    }
    console.log(`UI kit icon catalogue is current (${icons.size} icons).`)
    return
  }

  if (current !== next) {
    writeFileSync(generatedPath, next)
    console.log(`Wrote the UI kit icon catalogue (${icons.size} icons).`)
  } else {
    console.log(`UI kit icon catalogue is already current (${icons.size} icons).`)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run()
}
