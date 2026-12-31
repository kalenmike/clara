import { bold } from '../ui/color.ts'
import { runDesktopCommand } from './desktop.ts'
import { runTuiCommand } from './tui.ts'

const INTERFACES_HELP = `${bold('Clara interfaces')}

Manage the optional desktop and terminal interfaces.

Usage:
  clara interfaces desktop install|upgrade|status|uninstall [options]
  clara interfaces tui [-- <args>]
  clara interfaces tui install|upgrade|status|uninstall [options]

Desktop options:
  --registry <id>      registry source to read
  --base-url <url>     one-off registry source URL
  --version <v>        install a specific version
  --target <target>    platform target such as linux-x64
  --bin-dir <dir>      directory for the launcher
  --optional           skip without error when no build exists
  --allow-downgrade    upgrade: allow replacing with an older active release
  --yes                upgrade: confirm a downgrade without prompting
  --json               machine-readable status/install/upgrade output
  --purge              uninstall: remove pairing and cached app data

TUI options:
  --registry <id>      install: registry source to read
  --base-url <url>     install: one-off registry source URL
  --version <v>        install: a specific terminal version
  --target <target>    install: platform target such as linux-x64
  --bin-dir <dir>      directory for the clara-tui launcher
  --optional           install: skip without error when no build exists
  --allow-downgrade    upgrade: allow replacing with an older active release
  --yes                upgrade: confirm a downgrade without prompting
  --json               install, upgrade, or status: machine-readable output
  --purge              uninstall: remove every installed terminal version`

export function renderInterfacesHelp(args: readonly string[] = []): string {
  if (args[0] === 'desktop') {
    return [
      bold('Clara Desktop interface'),
      '',
      'Usage:',
      '  clara interfaces desktop install [--registry <id>] [--version <v>] [--target <target>] [--bin-dir <dir>] [--optional]',
      '  clara interfaces desktop upgrade [--registry <id>] [--base-url <url>] [--bin-dir <dir>] [--allow-downgrade] [--yes] [--json]',
      '  clara interfaces desktop status [--json]',
      '  clara interfaces desktop uninstall [--purge]',
    ].join('\n')
  }
  if (args[0] === 'tui') {
    return [
      bold('Clara terminal interface'),
      '',
      'Usage:',
      '  clara interfaces tui [-- <args>]',
      '  clara interfaces tui install [--registry <id>] [--version <v>] [--target <target>] [--bin-dir <dir>] [--optional] [--json]',
      '  clara interfaces tui upgrade [--registry <id>] [--base-url <url>] [--bin-dir <dir>] [--allow-downgrade] [--yes] [--json]',
      '  clara interfaces tui status [--json]',
      '  clara interfaces tui uninstall [--purge]',
    ].join('\n')
  }
  return INTERFACES_HELP
}

export async function runInterfacesCommand(args: readonly string[]): Promise<number> {
  const [sub = '', ...rest] = args
  if (sub === '' || sub === 'help' || sub === '--help' || sub === '-h') {
    console.log(renderInterfacesHelp(rest))
    return 0
  }
  if (sub === 'desktop') {
    if (rest[0] === '--help' || rest[0] === '-h' || rest[0] === 'help') {
      console.log(renderInterfacesHelp(['desktop']))
      return 0
    }
    return runDesktopCommand(rest)
  }
  if (sub === 'tui') {
    if (rest[0] === '--help' || rest[0] === '-h' || rest[0] === 'help') {
      console.log(renderInterfacesHelp(['tui']))
      return 0
    }
    return runTuiCommand(rest)
  }
  throw new Error(`unknown interface: ${sub} (expected desktop or tui)`)
}
