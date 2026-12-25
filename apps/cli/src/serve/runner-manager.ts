import { createLogger } from '@clara/logging'
import type { ClaraPaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import { HubRunnerController } from '../runner/hub-consumer.ts'
import {
  clearHubManagerPid,
  readHubRunnerControl,
  writeHubManagerPid,
} from '../runner/hub-control.ts'
import { probe } from '../service/probe.ts'
import { probeExpectation, SPECS } from '../service/specs.ts'

const CONTROL_POLL_MS = 5_000

/**
 * `clara __runner-manager` is the detached fallback when no supervisor is
 * running. It keeps publishing the hub consumer while the control is enabled
 * and exits as soon as the operator disables it.
 */
export async function serveRunnerManager(paths: ClaraPaths): Promise<number> {
  const logger = createLogger('runner')
  const env = process.env
  const health = async (): Promise<boolean> => {
    const spec = SPECS.engine
    const result = await probe(
      `${spec.url(resolvePorts(env))}${spec.healthPath}`,
      probeExpectation(spec)
    )
    return result.ok
  }

  const controller = new HubRunnerController({
    paths,
    env,
    role: 'daemon',
    health,
    keepAlive: true,
  })
  await controller.start()
  writeHubManagerPid(env, process.pid)

  let finished = false
  let poll: NodeJS.Timeout | undefined
  let resolveDone: (code: number) => void = () => undefined
  const done = new Promise<number>((resolve) => {
    resolveDone = resolve
  })

  const finish = async (code: number): Promise<void> => {
    if (finished) return
    finished = true
    if (poll) clearInterval(poll)
    poll = undefined
    try {
      await controller.stop()
    } catch (error) {
      logger.error(
        'runner manager stop failed',
        error instanceof Error ? error.message : String(error)
      )
    } finally {
      clearHubManagerPid(env)
      resolveDone(code)
    }
  }

  poll = setInterval(() => {
    if (finished) return
    if (!readHubRunnerControl(paths, env).enabled) void finish(0)
  }, CONTROL_POLL_MS)
  poll.unref()

  const onSignal = (): void => {
    void finish(0)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  if (!readHubRunnerControl(paths, env).enabled) await finish(0)
  return done
}
