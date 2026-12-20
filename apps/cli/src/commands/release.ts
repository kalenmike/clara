import { statusStack } from '../service/lifecycle.ts'
import { resolvePaths } from '../paths.ts'
import { resolvePorts } from '../ports.ts'
import { runSetup as setup } from '../setup/setup.ts'
import { detectService } from '../service-manager/index.ts'
import { detectRole } from '../state/role.ts'
import { cyan, dim } from '../ui/color.ts'
import { failure, success, warn } from '../ui/index.ts'
import { promptLine, promptSecret, readStdin } from '../ui/prompt.ts'
import { version } from '../version.ts'
import { parseFlags } from './flags.ts'

export { runUpdateCommand } from './upgrade.ts'

export async function runSetupCommand(args: readonly string[]): Promise<number> {
  const parsed = parseFlags(args)
  const paths = resolvePaths()
  const ports = resolvePorts()
  const interactive = !parsed.flags.has('non-interactive') && process.stdin.isTTY
  if (detectRole(paths) === 'adapter') {
    console.log(
      warn(
        'This machine is currently an adapter host. Setup will create and start the Clara services here.'
      )
    )
  }

  let username = parsed.options.get('username')
  if (!username && interactive) username = await promptLine('Hub owner username', 'admin')

  let password: string | undefined
  if (parsed.flags.has('password-stdin')) password = (await readStdin()).split('\n')[0]
  else if (parsed.options.has('password')) {
    const { readFileSync } = await import('node:fs')
    password = readFileSync(parsed.options.get('password')!, 'utf8').trim()
  } else if (username && interactive) {
    const first = await promptSecret('Hub owner password: ')
    const second = await promptSecret('Confirm password: ')
    if (first !== second) {
      console.error(failure('The passwords did not match.'))
      return 1
    }
    password = first
  }

  const token = parsed.options.get('token')
  const wantsService = !parsed.flags.has('no-service')
  const wantStart = !parsed.flags.has('no-start')
  if (interactive && wantsService && detectService() === 'none') {
    console.log(
      warn('No supported login service on this host; start the stack with `clara start`.')
    )
  }

  const result = await setup({
    paths,
    ports,
    ...(username ? { username } : {}),
    ...(password ? { password } : {}),
    ...(token ? { token } : {}),
    installService: wantsService,
    start: wantStart,
  })

  for (const step of result.steps) {
    const line =
      step.status === 'done'
        ? success(step.name)
        : step.status === 'skipped'
          ? warn(step.name)
          : failure(step.name)
    console.log(`${line}${step.detail ? dim(` — ${step.detail}`) : ''}`)
  }

  if (result.code === 0 && wantStart) {
    const report = await statusStack(paths, ports, ['hub', 'engine', 'web'])
    const hub = report.services.find((service) => service.name === 'hub')
    const web = report.services.find((service) => service.name === 'web')
    console.log('')
    console.log(success(`Clara ${version()} is ready`))
    if (hub) console.log(`  panel   ${cyan(`${hub.url}/`)}`)
    if (web) console.log(`  web     ${cyan(`${web.url}/`)}`)
    console.log('')
    console.log(dim('  pair a client    clara clients pair'))
    console.log(dim('  add an adapter   clara adapters search'))
  }
  return result.code
}
