import { REGISTRY_SECTIONS, type RegistrySection } from '@clara/registry'
import type { SitePackage } from './types.ts'
import type { RegistryWriter } from './write.ts'

const SECTION_LABELS: Record<RegistrySection, string> = {
  core: 'Core',
  interfaces: 'Interfaces',
  adapters: 'Harness adapters',
  plugins: 'Plugins',
  themes: 'Themes',
}

export type SiteOptions = {
  baseUrl: string
  generatedAt: Date
  installCommand?: boolean
}

/** Write the root package index, `_headers`, and `_redirects`. */
export function writeSite(
  writer: RegistryWriter,
  packages: readonly SitePackage[],
  options: SiteOptions
): void {
  writer.writeSite('index.html', renderIndex(packages, options))
  writer.writeSite('_headers', renderHeaders(writer))
  writer.writeSite(
    '_redirects',
    [
      '# Static registry. Document and artifact URLs resolve on their own;',
      '# there is no SPA fallback and there are no legacy registry paths.',
      '# Keep the one-line install URLs at the registry root.',
      '/install /v1/install 302',
      '/install.ps1 /v1/install.ps1 302',
      '',
    ].join('\n')
  )
}

function renderIndex(packages: readonly SitePackage[], options: SiteOptions): string {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const rows = REGISTRY_SECTIONS.map((section) => {
    const entries = packages.filter((entry) => entry.section === section)
    return `<section><h2>${escapeHtml(SECTION_LABELS[section])}</h2>${renderTable(entries)}</section>`
  }).join('\n')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clara registry</title>
<style>
:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
body { margin: 2rem auto; max-width: 72rem; padding: 0 1rem; line-height: 1.5; }
h1 { margin-bottom: 0.25rem; }
p.lede { margin-top: 0; opacity: 0.8; }
table { border-collapse: collapse; width: 100%; margin-bottom: 1.5rem; }
th, td { border-bottom: 1px solid #8884; padding: 0.4rem 0.5rem; text-align: left; vertical-align: top; }
code, pre { font-family: ui-monospace, monospace; }
pre { overflow-x: auto; padding: 0.75rem; border: 1px solid #8884; border-radius: 0.5rem; }
summary { cursor: pointer; }
details ul { margin: 0.25rem 0 0; padding-left: 1rem; }
</style>
</head>
<body>
<h1>Clara registry</h1>
<p class="lede">Generated ${escapeHtml(options.generatedAt.toISOString())}. Source base <code>${escapeHtml(baseUrl)}</code>. Every manifest is hash-chained; master and core indexes are Ed25519 signed.</p>
${options.installCommand === false ? '' : renderInstall(baseUrl)}
${rows}
</body>
</html>
`
}

function renderInstall(baseUrl: string): string {
  const rootUrl = baseUrl.replace(/\/v1\/?$/, '')
  return `<section><h2>Install Clara</h2>
<pre><code>curl -fsSL ${escapeHtml(rootUrl)}/install | sh</code></pre>
<p>Windows PowerShell:</p>
<pre><code>irm ${escapeHtml(rootUrl)}/install.ps1 | iex</code></pre>
</section>`
}

function renderTable(packages: readonly SitePackage[]): string {
  if (packages.length === 0) return '<p><em>No published packages.</em></p>'
  const rows = packages
    .map((entry) => {
      const provider = entry.provider ?? '—'
      const manifest = `/v1/${entry.manifestPath}`
      const version = `/v1/${entry.versionPath}`
      const artifacts =
        entry.artifacts.length === 0
          ? '—'
          : entry.artifacts
              .map(
                (artifact) =>
                  `<a href="${escapeAttribute(artifact.url)}">${escapeHtml(artifactUrlName(artifact.url))}</a>`
              )
              .join(' ')
      const install = entry.installPath
        ? ` <a href="/v1/${escapeAttribute(entry.installPath)}">install</a>`
        : ''
      return `<tr><td><strong>${escapeHtml(entry.product)}</strong><br><small>${escapeHtml(entry.name)}</small></td><td>${escapeHtml(provider)}</td><td><code>${escapeHtml(entry.version)}</code></td><td>${renderVersions(entry)}</td><td><a href="${escapeAttribute(manifest)}">manifest</a> · <a href="${escapeAttribute(version)}">version</a>${install}</td><td>${artifacts}</td></tr>`
    })
    .join('\n')
  return `<table><thead><tr><th>Package</th><th>Provider</th><th>Version</th><th>Versions</th><th>Manifests</th><th>Artifacts</th></tr></thead><tbody>
${rows}
</tbody></table>`
}

function renderVersions(entry: SitePackage): string {
  const versions = entry.versions ?? []
  if (versions.length <= 1) return '—'
  const items = versions
    .map((version) => {
      const manifest = versionManifestPath(entry, version)
      return `<li><a href="/v1/${escapeAttribute(manifest)}">${escapeHtml(version)}</a></li>`
    })
    .join('')
  return `<details><summary>${versions.length} versions</summary><ul>${items}</ul></details>`
}

function versionManifestPath(entry: SitePackage, version: string): string {
  const separator = entry.versionPath.lastIndexOf('/')
  return separator === -1
    ? `${version}.json`
    : `${entry.versionPath.slice(0, separator + 1)}${version}.json`
}

function renderHeaders(writer: RegistryWriter): string {
  const rules: string[] = []
  rules.push(headerRule('/', ['Content-Type: text/html; charset=utf-8', 'Cache-Control: no-cache']))
  rules.push(
    headerRule('/index.html', ['Content-Type: text/html; charset=utf-8', 'Cache-Control: no-cache'])
  )
  for (const rel of [...writer.files.keys()].sort()) {
    const path = `/${['v1', rel].join('/')}`
    rules.push(headerRule(path, headersFor(rel)))
  }
  return `${rules.join('\n')}\n`
}

function headersFor(rel: string): string[] {
  const headers = ['X-Content-Type-Options: nosniff']
  if (rel.endsWith('.json')) headers.push('Content-Type: application/json; charset=utf-8')
  else if (rel.endsWith('.sig')) headers.push('Content-Type: text/plain; charset=utf-8')
  else if (rel.endsWith('.html')) headers.push('Content-Type: text/html; charset=utf-8')
  else headers.push('Content-Type: text/plain; charset=utf-8')

  if (isImmutable(rel)) headers.push('Cache-Control: public, max-age=31536000, immutable')
  else headers.push('Cache-Control: no-cache')
  return headers
}

/** Versioned manifests, theme files, artifacts, and per-version scripts. */
export function isImmutable(rel: string): boolean {
  if (
    rel === 'index.json' ||
    rel === 'core/install.json' ||
    rel === 'public-key.txt' ||
    rel === 'install' ||
    rel === 'install.ps1' ||
    rel.endsWith('.sig')
  ) {
    return false
  }
  return /(?:^|\/)\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?(?:\.json|\/)/.test(rel)
}

function headerRule(path: string, headers: readonly string[]): string {
  return `${path}\n${headers.map((header) => `  ${header}`).join('\n')}`
}

function artifactUrlName(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    return name || url
  } catch {
    return url
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function escapeAttribute(value: string): string {
  return escapeHtml(value)
}
