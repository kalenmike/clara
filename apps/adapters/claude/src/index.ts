#!/usr/bin/env node
import { join } from 'node:path'
import { adapterVersion, runAdapterCli, type AdapterDefinition } from '@clara/adapter-runtime'
import { CLAUDE_CAPABILITIES } from './capabilities.ts'
import { claudePaths, adapterConfigPath, type ClaudeConfig } from './config.ts'
import { EventBus } from '@clara/adapter-runtime'
import { createAdapterApp } from './handler.ts'
import {
  installClaude,
  parseInstallOptions,
  resolveClaudeConfig,
  uninstallClaudeCommand,
} from './install.ts'
import { ClaudeRuntime } from './runtime.ts'
import { AgentSdkGateway } from './sdk.ts'
import { ThreadService } from './threads.ts'
import { ThreadStore } from './store.ts'
import { verifyClaude } from './verify.ts'

const ADAPTER_NAME = 'claude'
const ADAPTER_VERSION = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')

type Harness = { claude: ClaudeConfig }

let cachedGateway: { key: string; value: AgentSdkGateway } | undefined
let cachedEvents: EventBus | undefined
let cachedThreads: { key: string; value: ThreadService } | undefined
let cachedRuntime: { key: string; value: ClaudeRuntime } | undefined

function gateway(config: Harness): AgentSdkGateway {
  const key = JSON.stringify(config.claude)
  if (!cachedGateway || cachedGateway.key !== key) {
    cachedGateway = { key, value: new AgentSdkGateway(config.claude) }
  }
  return cachedGateway.value
}

function events(): EventBus {
  cachedEvents ??= new EventBus()
  return cachedEvents
}

function runtime(config: Harness): ClaudeRuntime {
  const key = JSON.stringify(config.claude)
  if (!cachedRuntime || cachedRuntime.key !== key) {
    cachedRuntime = {
      key,
      value: new ClaudeRuntime(gateway(config), threads(config), events(), config.claude),
    }
  }
  return cachedRuntime.value
}

function threads(config: Harness): ThreadService {
  const gatewayInstance = gateway(config)
  const key = JSON.stringify(config.claude)
  if (!cachedThreads || cachedThreads.key !== key) {
    cachedThreads = {
      key,
      value: new ThreadService(
        gatewayInstance,
        new ThreadStore(join(claudePaths().dataDir, 'catalog.json')),
        ADAPTER_VERSION,
        (event) => events().publish(event),
        config.claude
      ),
    }
  }
  return cachedThreads.value
}

const HELP = `Clara Claude Code adapter

Usage:
  clara-adapter-claude install [--pair <code>] [options]
  clara-adapter-claude pair [--pair <code>] [options]
  clara-adapter-claude serve
  clara-adapter-claude start|stop|logs [--lines <n>]
  clara-adapter-claude status
  clara-adapter-claude runner <status|start|stop> [--workspace <path>]
  clara-adapter-claude upgrade [--check] [--json]
  clara-adapter-claude clara <command...> [options]
  clara-adapter-claude verify [--directory <path>] [--write] [--json]
  clara-adapter-claude uninstall [--purge]
  clara-adapter-claude config-path

Install options:
  --pair <code>                  Pair the adapter with the hub
  --reuse-pairing                Reinstall with the saved pairing instead of enrolling
  --claude-path <path>           Use a system Claude Code binary
  --base-url <url>               Anthropic-compatible endpoint, such as Ollama
  --provider-id <id>             Clara provider id for that endpoint
  --provider-name <name>         Display name for that provider
  --model <model>                Default model for new threads
  --agent <agent>                Default agent for new threads
  --permission-mode <mode>       default, acceptEdits, plan, bypassPermissions, dontAsk, auto
  --max-turns <n>                Maximum agent turns per prompt
  --max-budget <usd>             Maximum spend per prompt
  --concurrency <n>              Concurrent active threads (default 2)
  --idle-timeout <minutes>       Keep idle Claude Code processes for this long (default 15)
  --additional-directory <path>  Extra directory Claude may access (repeatable)
  --skip-auth-check              Do not warn when the machine is signed out
  --no-service                   Write config without installing a user service
  --dry-run                      Print the plan without writing anything

Authentication stays on this machine. The adapter uses the existing Claude Code
login, or ANTHROPIC_API_KEY / CLAUDE_CODE_OAUTH_TOKEN from its environment.

The clara command runs the real Clara CLI. When it is missing, it downloads
the signed release into the standard version store; the adapter never bundles
the Clara services.

The adapter connects out to the hub over the same encrypted WebSocket connection
as the browser. It never listens on an inbound port.`

function definition(): AdapterDefinition<Harness> {
  return {
    name: ADAPTER_NAME,
    version: ADAPTER_VERSION,
    label: 'Claude Code',
    capabilities: CLAUDE_CAPABILITIES,
    paths: claudePaths(),
    probe: (config, timeoutMs) => gateway(config).probe(timeoutMs),
    createApp: ({ config, info }) =>
      createAdapterApp({
        claude: gateway(config),
        threads: threads(config),
        runtime: runtime(config),
        info,
        events: events(),
      }),
    describe: (config) => ({
      url: config.claude.claudePath ?? 'Claude Code (bundled)',
      label: 'Claude Code',
    }),
    statusLines: (config, probe) => {
      const catalog = gateway(config).lastInit()
      const plugins =
        catalog?.plugins.map((plugin) =>
          plugin.version ? `${plugin.name}@${plugin.version}` : plugin.name
        ) ?? []
      return [
        `claude:   ${config.claude.claudePath ?? 'Claude Code (bundled)'}${probe.version ? ` (${probe.version})` : ''}`,
        `config:   ${adapterConfigPath()}`,
        `plugins:  ${plugins.length > 0 ? plugins.join(', ') : 'available after the first turn'}`,
      ]
    },
    resolveHarness: async (args) => ({ claude: await resolveClaudeConfig(args) }),
    install: async (args, helpers) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      const result = await installClaude(parseInstallOptions(args))
      helpers.report?.(result.actions)
      helpers.warn?.(result.warnings)
      helpers.summary?.(result.summary)
    },
    uninstall: async (args) => {
      if (args.includes('--help') || args.includes('-h')) {
        console.log(HELP)
        return
      }
      uninstallClaudeCommand(args)
    },
    verify: (config, options) => verifyClaude(config, options),
    help: HELP,
  }
}

process.once('exit', () => {
  cachedRuntime?.value.close()
})

runAdapterCli(definition(), process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
