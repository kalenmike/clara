import type { ClaraClient } from '@clara/api-client'
import qrcode from 'qrcode-terminal'

type DevicePairingResponse = Awaited<ReturnType<ClaraClient['devices']['createPairing']>>
export type DevicePairing = DevicePairingResponse['pairing']

export type PairingOutputOptions = {
  noQr?: boolean
  noRelay?: boolean
}

/**
 * Print a browser pairing code with its link, expiry, and guidance. Relay
 * guidance comes from the transport the hub chose for the code.
 */
export function printClientPairing(
  pairing: DevicePairing,
  options: PairingOutputOptions = {}
): void {
  const expiresAt = Date.parse(pairing.expiresAt)
  const minutes = Number.isFinite(expiresAt)
    ? Math.max(1, Math.round((expiresAt - Date.now()) / 60_000))
    : 1

  console.log('')
  console.log('Clara pairing')
  console.log(`  Open:        ${pairing.link}`)
  console.log(`  Code:        ${pairing.code}`)
  console.log(`  Room:        ${pairing.room}`)
  console.log(`  Fingerprint: ${pairing.fingerprint}`)
  console.log(`  Expires:     in ${minutes} minute(s), one device`)
  if (pairing.transport === 'local') {
    console.log(
      options.noRelay
        ? '  Relay:       bypassed by --no-relay; this code only works on the local machine.'
        : '  Relay:       not used; this code only works on the local machine.'
    )
  } else {
    console.log('  Relay:       this code works through the configured relay.')
  }
  console.log('')
  if (!options.noQr) printPairingQr(pairing.link)
}

/**
 * A wrapped QR does not scan, so only print one the terminal can show whole.
 * On a narrow terminal the link and code above are the usable output.
 */
function printPairingQr(url: string): void {
  qrcode.generate(url, { small: true }, (rendered) => {
    const columns = terminalColumns()
    const width = Math.max(...rendered.split('\n').map((line) => line.length))
    if (columns !== null && width > columns) {
      console.log(
        `  QR:          skipped; it needs ${width} columns of this ${columns}-column terminal.`
      )
      console.log('               Widen the terminal, open the link above, or paste the code.')
      return
    }
    console.log(rendered)
  })
}

/** The terminal width, or null when the output is redirected. */
function terminalColumns(): number | null {
  const configured = Number(process.env.COLUMNS)
  const columns =
    Number.isFinite(configured) && configured > 0 ? configured : process.stdout.columns
  return typeof columns === 'number' && Number.isFinite(columns) && columns > 0
    ? Math.floor(columns)
    : null
}
