import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  AdapterVerifyCheck,
  AdapterVerifyOptions,
  AdapterVerifyReport,
} from '@clara/adapter-runtime'
import { AcpControl } from './acp/control.ts'
import { CatalogService } from './catalog.ts'
import { adapterDataDir, type AdapterConfig } from './config.ts'
import { deleteConversation, findAgyBinary, probeAntigravity } from './discover.ts'
import { toAntigravityError } from './errors.ts'
import { ThreadStore } from './store.ts'
import { ThreadService } from './threads.ts'

/**
 * Check the paired adapter against the user's Antigravity. No check sends a
 * prompt, so none uses quota. `--write` creates a scratch thread and deletes it.
 */
export async function verifyAntigravity(
  config: AdapterConfig,
  options: AdapterVerifyOptions
): Promise<AdapterVerifyReport> {
  const checks: AdapterVerifyCheck[] = []
  const directory = options.directory ?? process.cwd()
  const probe = await probeAntigravity(config.antigravity)
  checks.push({
    name: 'probe',
    status: probe.ok ? 'ok' : 'fail',
    detail: probe.ok
      ? `Antigravity ${probe.version ?? 'unknown'} answered in ${probe.latencyMs}ms`
      : (probe.message ?? probe.code),
  })
  const report: AdapterVerifyReport = {
    adapter: 'antigravity',
    label: 'Antigravity',
    ...(probe.version ? { harness: `Antigravity ${probe.version}` } : {}),
    checks,
  }
  const binary = findAgyBinary(config.antigravity.agyPath)
  if (!probe.ok || !binary) return report

  const check = async (name: string, run: () => Promise<Omit<AdapterVerifyCheck, 'name'>>) => {
    try {
      checks.push({ name, ...(await run()) })
    } catch (cause) {
      checks.push({ name, status: 'fail', detail: toAntigravityError(cause).message })
    }
  }

  const scratch = mkdtempSync(join(tmpdir(), 'clara-antigravity-verify-'))
  const control = new AcpControl(binary, join(scratch, 'control'))
  // The running adapter owns its state file, so work on a copy.
  const state = join(adapterDataDir(), 'threads.json')
  const copy = join(scratch, 'saved.json')
  if (existsSync(state)) cpSync(state, copy)
  const saved = new ThreadStore(copy)
  const known = saved.catalogSession(directory)
  const service = (store: ThreadStore) =>
    new ThreadService({
      config: config.antigravity,
      binary,
      control,
      store,
      version: 'verify',
      publish: () => {},
    })
  try {
    await check('catalog', async () => {
      const catalog = new CatalogService(binary, control, saved)
      const models = await catalog.models(directory)
      const commands = await catalog.commands(directory)
      const skills = await catalog.skills(directory)
      return {
        status: 'ok',
        detail: `${models.data.length} models, ${commands.data.length} commands, ${skills.data.length} skills`,
      }
    })
    await check('threads', async () => {
      const threads = service(saved)
      const first = (await threads.list({ directory, limit: 1 })).data[0]
      if (!first) return { status: 'skip', detail: `no conversations in ${directory}` }
      const { messages } = await threads.transcript(first.id)
      return { status: 'ok', detail: `read ${messages.length} messages from ${first.id}` }
    })
    if (options.write) {
      await check('round-trip', async () => {
        const threads = service(new ThreadStore(join(scratch, 'threads.json')))
        const { id } = await threads.create({ location: { directory } })
        await threads.remove(id)
        return { status: 'ok', detail: `created and deleted ${id}` }
      })
    } else {
      checks.push({
        name: 'round-trip',
        status: 'skip',
        detail: 'pass --write to create and delete a scratch thread',
      })
    }
  } finally {
    await control.close()
    const created = saved.catalogSession(directory)
    if (created && created !== known) await deleteConversation(binary, created).catch(() => {})
    rmSync(scratch, { recursive: true, force: true })
  }
  return report
}
