#!/usr/bin/env node
import { adapterVersion, runAdapterCli, type AdapterDefinition } from '@clara/adapter-runtime'
import { createOpenCodeService, type OpenCodeService } from './connection.ts'
import { openCodePaths, type OpenCodeConfig } from './config.ts'
import { findOpenCodeBinary } from './discover.ts'
import { createAdapterApp } from './handler.ts'
import {
  installOpenCode,
  parseInstallOptions,
  resolveOpenCodeConfig,
  uninstallOpenCodeCommand,
} from './install.ts'
import { verifyOpenCode } from './verify.ts'

const ADAPTER_NAME = 'opencode'
const ADAPTER_VERSION = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')

const CAPABILITIES = {
  projects: { list: true, update: true, archive: true, unarchive: true, delete: true },
  threads: {
    list: true,
    create: true,
    update: true,
    delete: true,
    fork: true,
    move: true,
    view: true,
    prompt: true,
    synthetic: true,
    command: true,
    interrupt: true,
    retract: true,
    compact: true,
    agent: true,
    mode: true,
    model: true,
    context: true,
  },
  messages: true,
  forms: true,
  inbox: true,
  permissions: true,
  catalog: {
    agents: true,
    models: true,
    providers: true,
    commands: true,
    skills: true,
    references: true,
  },
  files: { find: true, list: true, read: true, artifacts: true },
  directories: { list: true, create: true },
  vcs: true,
  git: true,
  events: true,
  maintenance: { update: true },
  host: { metrics: true },
  /** Reports OpenCode Go plan usage at `/harness/v1/usage`. */
  usage: true,
  todos: true,
}

type Harness = { opencode: OpenCodeConfig }

const HELP = `Clara OpenCode adapter

Usage:
  clara-adapter-opencode install [--pair <code>] [options]
  clara-adapter-opencode pair [--pair <code>] [--opencode-url <url>] [--opencode-path <path>]
  clara-adapter-opencode serve
  clara-adapter-opencode start|stop|logs [--lines <n>]
  clara-adapter-opencode status
  clara-adapter-opencode runner <status|start|stop> [--workspace <path>]
  clara-adapter-opencode upgrade [--check] [--json]
  clara-adapter-opencode clara <command...> [options]
  clara-adapter-opencode verify [--directory <path>] [--write] [--json]
  clara-adapter-opencode uninstall [--purge]
  clara-adapter-opencode config-path

Install options:
  --pair <code>            Pair the adapter with the hub
  --reuse-pairing          Reinstall with the saved pairing instead of enrolling
  --opencode-url <url>     OpenCode server URL
  --opencode-username <u>  OpenCode username (default opencode)
  --opencode-password <p>  OpenCode password
  --opencode-path <path>   OpenCode CLI binary for a local fallback server
  --mcp                    Register the MCP bridge in OpenCode
  --no-binding             Skip the OpenCode plugin, agent, and MCP config
  --no-service             Write config without installing a user service
  --force                  Replace files this installer did not generate
  --dry-run                Print the plan without writing anything

The clara command runs the real Clara CLI. When it is missing, it downloads
the signed release into the standard version store; the adapter never bundles
the Clara services.

The adapter connects out to the hub over the same encrypted WebSocket connection
as the browser. It never listens on an inbound port.`

let active: { key: string; service: OpenCodeService } | undefined

function serviceFor(config: Harness): OpenCodeService {
  const key = JSON.stringify(config.opencode)
  if (active?.key === key) return active.service
  const previous = active
  active = { key, service: createOpenCodeService(config.opencode) }
  if (previous) void previous.service.close()
  return active.service
}

function definition(): AdapterDefinition<Harness> {
  return {
    name: ADAPTER_NAME,
    version: ADAPTER_VERSION,
    label: 'OpenCode',
    capabilities: CAPABILITIES,
    paths: openCodePaths(),
    probe: (config, timeoutMs, options) => serviceFor(config).probe(timeoutMs, options),
    createApp: ({ config, info }) =>
      createAdapterApp({
        opencode: serviceFor(config),
        info,
      }),
    describe: (config) => {
      const backend = serviceFor(config).activeBackend
      return {
        url:
          backend?.url ??
          config.opencode.url ??
          (config.opencode.opencodePath
            ? `managed: ${config.opencode.opencodePath}`
            : 'OpenCode (managed)'),
        label: 'OpenCode',
      }
    },
    statusLines: (config) => [
      `mode:     ${config.opencode.url ? 'server with local fallback' : 'local OpenCode server'}`,
      `binary:   ${config.opencode.opencodePath ?? findOpenCodeBinary() ?? 'not found'}`,
    ],
    dispose: async () => {
      const current = active
      active = undefined
      await current?.service.close()
    },
    resolveHarness: async (args) => ({ opencode: await resolveOpenCodeConfig(args) }),
    install: async (args, helpers) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      const result = await installOpenCode(parseInstallOptions(args))
      helpers.report?.(result.actions)
      helpers.warn?.(result.warnings)
      helpers.summary?.(result.summary)
    },
    uninstall: async (args) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      uninstallOpenCodeCommand(args)
    },
    verify: (config, options) => verifyOpenCode(config, options),
    help: HELP,
  }
}

runAdapterCli(definition(), process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
