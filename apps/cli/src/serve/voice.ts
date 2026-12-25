import { spawn, type ChildProcess } from 'node:child_process'
import { createLogger } from '@clara/logging'
import { resolvePorts, type Ports } from '../ports.ts'

export type VoiceLaunch = {
  command: string
  args: string[]
  env: NodeJS.ProcessEnv
}

/** The Blab executable: `CLARA_VOICE_COMMAND` or `blab` from PATH, never a shell. */
export function resolveVoiceCommand(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CLARA_VOICE_COMMAND?.trim()
  return configured || 'blab'
}

/**
 * Prepare the external Blab process. Clara owns the port argument and maps its
 * own config-dir override onto Blab's `BLAB_CONFIG_DIR`, while a value already
 * set for Blab's own environment wins.
 */
export function voiceLaunchOptions(
  env: NodeJS.ProcessEnv = process.env,
  ports: Ports = resolvePorts(env)
): VoiceLaunch {
  const command = resolveVoiceCommand(env)
  const nextEnv: NodeJS.ProcessEnv = { ...env }
  const blabConfigDir = env.BLAB_CONFIG_DIR?.trim()
  const claraConfigDir = env.CLARA_VOICE_CONFIG_DIR?.trim()
  if (!blabConfigDir && claraConfigDir) nextEnv.BLAB_CONFIG_DIR = claraConfigDir
  return {
    command,
    args: ['--port', String(ports.voice)],
    env: nextEnv,
  }
}

/**
 * Run the externally installed Blab server as the `voice` service child.
 * Output stays in the service log via inherited stdio; missing executables and
 * failed starts fail this process instead of crashing the supervisor or hub.
 */
export async function serveVoice(): Promise<void> {
  const logger = createLogger('voice')
  const ports = resolvePorts()
  const launch = voiceLaunchOptions(process.env, ports)
  logger.info(`starting ${launch.command} on 127.0.0.1:${ports.voice}`)
  const code = await runVoiceProcess(launch, logger)
  if (code !== 0) process.exitCode = code
}

export async function runVoiceProcess(
  launch: VoiceLaunch,
  logger: {
    info: (message: string, detail?: unknown) => void
    error: (message: string, detail?: unknown) => void
  }
): Promise<number> {
  return new Promise((resolve) => {
    let settled = false
    let stopping = false
    const finish = (code: number): void => {
      if (settled) return
      settled = true
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
      resolve(code)
    }
    const forward = (signal: NodeJS.Signals): void => {
      stopping = true
      if (child.exitCode !== null || child.signalCode !== null) return
      try {
        child.kill(signal)
      } catch {
        // The child already exited.
      }
    }
    const onSigint = (): void => forward('SIGINT')
    const onSigterm = (): void => forward('SIGTERM')
    const child: ChildProcess = spawn(launch.command, launch.args, {
      env: launch.env,
      stdio: 'inherit',
      windowsHide: true,
    })
    process.once('SIGINT', onSigint)
    process.once('SIGTERM', onSigterm)
    child.once('error', (cause: NodeJS.ErrnoException) => {
      if (cause.code === 'ENOENT') {
        logger.error(
          `The Blab executable "${launch.command}" was not found. Install Blab, or set CLARA_VOICE_COMMAND to its path.`
        )
      } else {
        logger.error(`Could not start Blab (${launch.command})`, cause.message)
      }
      finish(cause.code === 'ENOENT' ? 127 : 1)
    })
    child.once('exit', (code, signal) => {
      if (stopping) {
        finish(0)
        return
      }
      if (code === 0) {
        finish(0)
        return
      }
      logger.error(
        `Blab exited unexpectedly${code !== null ? ` with code ${code}` : signal ? ` on ${signal}` : ''}.`
      )
      finish(code && code > 0 ? code : 1)
    })
  })
}
