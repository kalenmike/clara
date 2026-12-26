#!/usr/bin/env node
import { join } from 'node:path'
import {
  adapterPaths,
  adapterVersion,
  argValue,
  defaultHelp,
  describeService,
  hasFlag,
  runAdapterCli,
  startAdapterProcess,
  type AdapterDefinition,
  type AdapterVerifyCheck,
} from '@clara/adapter-runtime'
import { Catalog } from './catalog.ts'
import { findBinary, probe, type Harness } from './discovery.ts'
import { capabilities, createApp } from './handler.ts'
import { Runtime } from './runtime.ts'
import { requireDirectory } from './threads.ts'

const name = 'codex'
const label = 'Codex'
const version = adapterVersion(process.env.CLARA_BUILD_ADAPTER_VERSION ?? '0.0.0')
const paths = adapterPaths(name)
let runtime: Runtime | undefined

const definition: AdapterDefinition<Harness> = {
  name,
  label,
  version,
  paths,
  capabilities,
  probe,
  createApp: ({ config, info }) => {
    runtime = new Runtime(
      config.codex.binary,
      version,
      join(paths.dataDir, 'prompts'),
      join(paths.dataDir, 'modes'),
      join(paths.dataDir, 'telemetry')
    )
    return createApp(runtime, info, () => probe(config))
  },
  dispose: () => runtime?.close(),
  describe: (config) => ({ url: config.codex.binary, label }),
  resolveHarness: async (args) => {
    const binary = findBinary(argValue(args, '--codex-path'))
    if (!binary)
      throw new Error('Codex CLI was not found. Install Codex or specify --codex-path <path>.')
    const config = { codex: { binary } }
    const checked = await probe(config)
    if (!checked.ok) throw new Error(checked.message)
    return config
  },
  install: async (args, helpers) => {
    if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
      console.log(definition.help)
      return
    }
    const reuse = hasFlag(args, '--reuse-pairing')
    const saved = reuse ? helpers.config() : undefined
    if (reuse && !saved) throw new Error('No saved Codex pairing. Run install with --pair <code>.')
    const binaryArg = argValue(args, '--codex-path')
    const harness = await definition.resolveHarness(
      !binaryArg && saved ? ['--codex-path', saved.codex.binary] : args
    )
    if (hasFlag(args, '--dry-run')) {
      helpers.summary?.(`Use Codex at ${harness.codex.binary}`)
      return
    }
    if (saved) {
      helpers.writeConfig({ ...saved, ...harness })
      helpers.summary?.('Reused the saved Codex pairing.')
    } else {
      await helpers.pair([...args, ...(binaryArg ? [] : ['--codex-path', harness.codex.binary])])
    }
    if (hasFlag(args, '--no-service')) return
    const service = helpers.installService()
    helpers.report?.(service.actions)
    if (service.warning) helpers.warn?.(service.warning)
    const started =
      service.service === 'none' || service.warning
        ? startAdapterProcess({ name, label, entry: helpers.entry, paths })
        : service
    if (started !== service) helpers.report?.(started.actions)
    const summary = describeService(started)
    if (summary) helpers.summary?.(summary)
  },
  verify: async (config, options) => {
    const checked = await probe(config)
    const checks: AdapterVerifyCheck[] = [
      {
        name: 'probe',
        status: checked.ok ? 'ok' : 'fail',
        detail: checked.ok ? `Codex ${checked.version}` : (checked.message ?? checked.code),
      },
    ]
    if (checked.ok) {
      const scratch = new Runtime(config.codex.binary, version)
      try {
        const directory = requireDirectory(options.directory ?? process.cwd())
        const models = await new Catalog(scratch.rpc).models(directory)
        const { data } = await scratch.threads.list({ directory, limit: '1' })
        if (data[0]) await scratch.threads.messages(data[0].id, { limit: '1' })
        checks.push({
          name: 'app-server',
          status: 'ok',
          detail: `Read ${models.data.length} models and ${data.length} thread(s)`,
        })
        if (options.write) {
          await scratch.rpc.request('thread/start', { cwd: directory, ephemeral: true })
          checks.push({
            name: 'scratch-thread',
            status: 'ok',
            detail: 'Started an ephemeral Codex thread',
          })
        }
      } catch (error) {
        checks.push({
          name: 'app-server',
          status: 'fail',
          detail: error instanceof Error ? error.message : String(error),
        })
      } finally {
        scratch.close()
      }
    }
    return { adapter: name, label, harness: checked.version, checks }
  },
}
definition.help = `${defaultHelp(definition)}

Codex install options:
  --codex-path <path>     Use a specific Codex CLI executable
  --reuse-pairing         Install with the saved pairing
  --no-service            Write config for foreground use
  --dry-run              Check the executable without writing adapter config

Requires Codex CLI 0.180.0 or later. Sign in on the adapter host with codex login.`

runAdapterCli(definition, process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
