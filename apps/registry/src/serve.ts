import { createServer, type IncomingMessage, type Server } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'

export type ServeOptions = {
  dir: string
  host?: string
  port?: number
  /** Public registry URL (base or `/v1`) to advertise instead of the listener address. */
  publicUrl?: string
}

/** Serve a generated registry under `/v1` for local development. */
export function serveRegistry(options: ServeOptions): Server {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 8799
  const root = join(options.dir, 'v1')
  const publicUrl = options.publicUrl ? parsePublicUrl(options.publicUrl) : undefined
  const advertisedRegistryHost = urlHost(advertisedHost(host))
  const fallbackOrigin = `http://${advertisedRegistryHost}:${port}`

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', fallbackOrigin)
    if (url.pathname === '/' || url.pathname === '') {
      const origin = publicUrl?.origin ?? requestOrigin(request, fallbackOrigin)
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`Clara registry\n\n${origin}/v1/index.json\n`)
      return
    }
    if (!url.pathname.startsWith('/v1/')) {
      notFound(response, 'Use /v1/... for the registry.')
      return
    }
    const rel = decodeURIComponent(url.pathname.slice('/v1/'.length))
    if (!rel || rel.includes('..') || rel.includes('\\')) {
      notFound(response, 'Invalid path.')
      return
    }
    const path = normalize(join(root, ...rel.split('/')))
    if (!path.startsWith(root + sep) && path !== root) {
      notFound(response, 'Invalid path.')
      return
    }
    if (!existsSync(path) || !statSync(path).isFile()) {
      notFound(response, `No registry file at /v1/${rel}.`)
      return
    }
    const body = readFileSync(path)
    response.writeHead(200, {
      'content-type': contentType(path),
      'content-length': body.length,
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    })
    if (request.method === 'HEAD') response.end()
    else response.end(body)
  })

  server.listen(port, host, () => {
    const address = server.address()
    const actualPort = typeof address === 'object' && address ? address.port : port
    const registryUrl =
      publicUrl?.registryUrl ?? `http://${advertisedRegistryHost}:${actualPort}/v1`
    console.log(`Clara dev registry: ${registryUrl}`)
    console.log(`Add it with: clara registry add dev ${registryUrl} --trusted`)
    if (needsListeningAddress(host)) {
      console.log(`Listening on http://${urlHost(host)}:${actualPort}`)
      console.warn(
        'Warning: this dev registry has no authentication; any device that can reach this host on the port can download test artifacts.'
      )
    }
  })
  return server
}

function parsePublicUrl(value: string): { origin: string; registryUrl: string } {
  const url = new URL(value)
  const origin = url.origin
  const pathname = url.pathname.replace(/\/+$/, '')
  url.pathname = pathname.endsWith('/v1') ? pathname : `${pathname}/v1`
  url.search = ''
  url.hash = ''
  return { origin, registryUrl: url.toString().replace(/\/$/, '') }
}

function requestOrigin(request: IncomingMessage, fallback: string): string {
  const host = request.headers.host?.trim()
  return host ? `http://${host}` : fallback
}

function isWildcardHost(host: string): boolean {
  return host === '0.0.0.0' || host === '::' || host === '[::]'
}

function isLoopbackHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '127.0.0.1' ||
    host.startsWith('127.')
  )
}

function needsListeningAddress(host: string): boolean {
  return isWildcardHost(host) || !isLoopbackHost(host)
}

function advertisedHost(host: string): string {
  if (host === '0.0.0.0') return '127.0.0.1'
  if (host === '::' || host === '[::]') return '::1'
  return host
}

function urlHost(host: string): string {
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`
  return host
}

function notFound(response: import('node:http').ServerResponse, message: string): void {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end(`${message}\n`)
}

function contentType(path: string): string {
  if (path.endsWith('install') || path.endsWith('install.sh'))
    return 'text/x-shellscript; charset=utf-8'
  if (path.endsWith('.ps1')) return 'text/plain; charset=utf-8'
  if (path.endsWith('.json') || extname(path) === '.json') {
    return 'application/json; charset=utf-8'
  }
  if (path.endsWith('.html')) return 'text/html; charset=utf-8'
  if (path.endsWith('.tar.gz')) return 'application/gzip'
  return 'text/plain; charset=utf-8'
}
