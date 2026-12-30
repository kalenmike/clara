#!/usr/bin/env node
import { join } from 'node:path'
import type { AdapterProbe } from '@clara/adapter-runtime'
import { adapterVersion, runAdapterCli, type AdapterDefinition } from '@clara/adapter-runtime'
import { ANTIGRAVITY_CAPABILITIES } from './capabilities.ts'
import { AcpControl } from './acp/control.ts'
import {
  adapterConfigPath,
  adapterDataDir,
  antigravityPaths,
  controlDir,
  type AntigravityConfig,
} from './config.ts'
import { CatalogService } from './catalog.ts'
import {
  findAgyBinary,
  parseInstallOptions,
  probeAntigravity,
  resolveAntigravityConfig,
} from './discover.ts'
import { EventBus } from '@clara/adapter-runtime'
import { createAdapterApp } from './handler.ts'
import { installAntigravity, uninstallAntigravityCommand } from './install.ts'
import { AntigravityRuntime } from './runtime.ts'
import { ThreadStore } from './store.ts'
import { ThreadService } from './threads.ts'
import { verifyAntigravity } from './verify.ts'

const ADAPTER_NAME = 'antigravity'
const ADAPTER_VERSION = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')

type Harness = { antigravity: AntigravityConfig }

type Bundle = {
  threads: ThreadService
  runtime: AntigravityRuntime
  catalog: CatalogService
  events: EventBus
  probe: () => Promise<AdapterProbe>
  close: () => Promise<void>
}

let cached: { key: string; value: Bundle } | undefined

const HELP = `Clara Antigravity adapter

Usage:
  clara-adapter-antigravity install [--pair <code>] [options]
  clara-adapter-antigravity pair [--pair <code>] [options]
  clara-adapter-antigravity serve
  clara-adapter-antigravity start|stop|logs [--lines <n>]
  clara-adapter-antigravity status
  clara-adapter-antigravity runner <status|start|stop> [--workspace <path>]
  clara-adapter-antigravity upgrade [--check] [--json]
  clara-adapter-antigravity clara <command...> [options]
  clara-adapter-antigravity verify [--directory <path>] [--write] [--json]
  clara-adapter-antigravity uninstall [--purge]
  clara-adapter-antigravity config-path

Install options:
  --pair <code>                  Pair the adapter with the hub
  --reuse-pairing                Reinstall with the saved pairing instead of enrolling
  --agy-path <path>              Use a specific agy binary
  --model <id>                   Default model for new threads, such as gemini-helium
  --effort <level>               Default thinking level for new threads
  --idle-timeout <minutes>       Keep idle Antigravity processes for this long (default 15)
  --max-processes <n>            Maximum live Antigravity processes (default 3)
  --no-service                   Write config without installing a user service
  --dry-run                      Print the plan without writing anything

The adapter runs the agy installed on this machine through \`agy acp\` and shares
its conversations, skills, permission rules, and MCP servers. Sign in with
\`agy login\`; Clara never reads or stores that login. The adapter turns off agy's
automatic updates for the processes it starts, so run \`agy update\` yourself.

The clara command runs the real Clara CLI. When it is missing, it downloads
the signed release into the standard version store; the adapter never bundles
the Clara services.

The adapter connects out to the hub over the same encrypted WebSocket connection
as the browser. It never listens on an inbound port.`

function bundle(config: Harness): Bundle {
  const key = JSON.stringify(config.antigravity)
  if (cached && cached.key === key) return cached.value
  if (cached) void cached.value.close()
  const binary = findAgyBinary(config.antigravity.agyPath)
  if (!binary) {
    throw new Error(
      'Antigravity was not found. Install it from https://antigravity.google, or reinstall the adapter with --agy-path <path>.'
    )
  }
  const events = new EventBus()
  const store = new ThreadStore(join(adapterDataDir(), 'threads.json'))
  const control = new AcpControl(binary, controlDir())
  const threads = new ThreadService({
    config: config.antigravity,
    binary,
    control,
    store,
    version: ADAPTER_VERSION,
    publish: (event) => events.publish(event),
  })
  const runtime = new AntigravityRuntime(config.antigravity, binary, threads, store, events)
  const value: Bundle = {
    threads,
    runtime,
    catalog: new CatalogService(binary, control, store),
    events,
    probe: () => probeAntigravity(config.antigravity),
    close: async () => {
      await Promise.all([runtime.close(), control.close()])
    },
  }
  cached = { key, value }
  return value
}

function definition(): AdapterDefinition<Harness> {
  return {
    name: ADAPTER_NAME,
    version: ADAPTER_VERSION,
    label: 'Antigravity',
    capabilities: ANTIGRAVITY_CAPABILITIES,
    paths: antigravityPaths(),
    probe: (config) => probeAntigravity(config.antigravity),
    createApp: ({ config, info }) => {
      const value = bundle(config)
      return createAdapterApp({
        threads: value.threads,
        runtime: value.runtime,
        catalog: value.catalog,
        events: value.events,
        info,
        probe: () => value.probe(),
      })
    },
    describe: (config) => ({
      url: config.antigravity.agyPath ?? 'Antigravity (not resolved)',
      label: 'Antigravity',
    }),
    resolveHarness: async (args) => ({
      antigravity: resolveAntigravityConfig(parseInstallOptions(args)),
    }),
    install: async (args, helpers) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      const result = await installAntigravity(parseInstallOptions(args))
      helpers.report?.(result.actions)
      helpers.warn?.(result.warnings)
      helpers.summary?.(result.summary)
    },
    uninstall: async (args) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      uninstallAntigravityCommand(args)
    },
    verify: (config, options) => verifyAntigravity(config, options),
    statusLines: (config, probe) => [
      `agy:      ${config.antigravity.agyPath ?? 'unresolved'}${probe.version ? ` (${probe.version})` : ''}`,
      `config:   ${adapterConfigPath()}`,
    ],
    help: HELP,
  }
}

process.once('exit', () => {
  void cached?.value.close()
})

runAdapterCli(definition(), process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
