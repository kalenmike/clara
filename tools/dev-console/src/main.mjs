#!/usr/bin/env node
// `pnpm dev:console`: start the loopback Clara Dev console and open it.

import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { createDevConsoleServer } from './server.mjs'

const HELP = `Clara Dev console

Usage:
  pnpm dev:console [--port <port>] [--no-open]

Options:
  --port <port>   loopback port to use (default 5180)
  --no-open       print the URL without opening a browser
  --help          show this help

The console binds only to 127.0.0.1 and runs actions from the current checkout.
`

function parseCli() {
  let parsed
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      strict: true,
      allowPositionals: false,
      options: {
        port: { type: 'string', default: '5180' },
        'no-open': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    })
  } catch (error) {
    console.error(`dev:console: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(2)
  }
  if (parsed.values.help) {
    console.log(HELP)
    process.exit(0)
  }
  const port = Number(parsed.values.port)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    console.error('dev:console: --port must be an integer between 1 and 65535.')
    process.exit(2)
  }
  return { port, open: !parsed.values['no-open'] }
}

function openBrowser(url) {
  let command
  let args
  if (process.platform === 'darwin') {
    command = 'open'
    args = [url]
  } else if (process.platform === 'win32') {
    command = 'cmd'
    args = ['/c', 'start', '', url]
  } else {
    command = 'xdg-open'
    args = [url]
  }
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true })
    child.on('error', () => {})
    child.unref()
  } catch {
    // Opening the browser is best-effort; the URL is printed below.
  }
}

const { port, open } = parseCli()
const consoleServer = createDevConsoleServer({ root: process.cwd(), port })
let closing = false

async function stop() {
  if (closing) return
  closing = true
  try {
    await consoleServer.close()
  } finally {
    process.exit(0)
  }
}

process.once('SIGINT', () => {
  void stop()
})
process.once('SIGTERM', () => {
  void stop()
})

try {
  const { url } = await consoleServer.listen()
  console.log('')
  console.log('  Clara Dev')
  console.log(`  ${url}`)
  console.log(`  Checkout: ${process.cwd()}`)
  console.log('  Local only. Press Ctrl+C to stop; console-managed servers stop with it.')
  console.log('')
  if (open) openBrowser(url)
} catch (error) {
  if (error?.code === 'EADDRINUSE') {
    console.error(
      `dev:console: port ${port} is already in use. Pass --port <port> to choose another.`
    )
  } else {
    console.error(`dev:console: ${error instanceof Error ? error.message : String(error)}`)
  }
  process.exit(1)
}
