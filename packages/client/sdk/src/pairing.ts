import {
  HARNESS_PAIRING_CODE_PREFIX,
  parseHarnessPairingInput,
  parsePairingInput,
  type PairingPayload,
} from '@clara/shared-types'

/**
 * Browser codes and adapter codes look alike but enroll different things.
 * Name the adapter case so a panel code is not reported as random text.
 */
export function pairingInputError(input: string): string {
  const value = input.trim()
  if (!value) return 'Enter a Clara pairing code or link.'
  const pairing = parsePairingInput(value)
  if (pairing) return pairingGrantError(pairing)
  const harness = parseHarnessPairingInput(value)
  if (harness || value.startsWith(HARNESS_PAIRING_CODE_PREFIX)) {
    const kind = harness && /^[a-z0-9_-]+$/i.test(harness.kind) ? harness.kind : null
    const install = kind
      ? `Run \`clara adapters install ${kind} --pair <code>\` on the machine that runs your harness.`
      : 'Install it from the hub panel on the machine that runs your harness.'
    return `That is a harness adapter pairing code. ${install} To pair this client, use a code from the hub's Pair Client flow (\`clara clients pair\`).`
  }
  return 'That does not look like a Clara pairing code or link. Clara pairing codes start with clara1_.'
}

/**
 * A relay code signs the enrollment with a one-time grant that the relay checks
 * before the WebSocket upgrade. A code without one can never enroll, so reject
 * it before opening a socket. Local codes still use the enrollment token alone.
 */
export function pairingGrantError(pairing: PairingPayload): string {
  if (pairing.room === 'local') return ''
  if (pairing.wsUrl.startsWith('ws://') || pairing.wsUrl.startsWith('wss://')) {
    if (!pairing.grant?.trim()) {
      return 'This relay pairing code has no enrollment grant. Generate a new pairing code on the hub and pair again.'
    }
  }
  return ''
}

/** Parse a code or link without throwing. */
export function parseClaraPairing(input: string): PairingPayload | null {
  return parsePairingInput(input.trim())
}
