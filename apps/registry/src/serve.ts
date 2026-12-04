import { createServer, type Server } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'

export type ServeOptions = {
  dir: string
  host?: string
  port?: number
}

/** Serve a generated registry under `/v1` for local development. */
export function serveRegistry(options: ServeOptions): Server {
  const host = options.host ?? '127.0.0.1'
  const port = options.port ?? 8799
  const root = join(options.dir, 'v1')

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${host}:${port}`)
    if (url.pathname === '/' || url.pathname === '') {
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
      response.end(`Clara registry\n\n${url.origin}/v1/index.json\n`)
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
    console.log(`Clara dev registry: http://${host}:${port}/v1`)
    console.log(`Add it with: clara registry add dev http://${host}:${port}/v1 --trusted`)
  })
  return server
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
