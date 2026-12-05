import { WebSocket } from 'ws'
import { HARNESS_PROTOCOL_VERSION } from '@clara/harness-protocol'
import {
  ReplayGuard,
  bytesToBase64Url,
  deriveV4SessionKeys,
  generateEphemeralKeyPair,
  open,
  randomBytes,
  seal,
  utf8,
  verifyV4HelloMac,
  type V4SessionKeys,
} from '@clara/crypto'
import {
  PROTOCOL_VERSION,
  RELAY_AUTH_PREFIX,
  RELAY_ROLE_PREFIX,
  RELAY_SUBPROTOCOL,
  isErrorFrame,
  isHubHelloFrameV4,
  isSealedFrame,
  type AdapterEnrolledState,
  type AdapterHostIdentity,
  type AdapterState,
  type ClaraState,
} from '@clara/shared-types'
import { REINSTALL_GRANT_MESSAGE, isLocalHubUrl } from './config.ts'
import { describeError, isConnectionFailure } from './errors.ts'
import { readHostIdentity } from './host-identity.ts'
import { adapterInstallCommand } from './service.ts'

export type EnrollmentInput = {
  wsUrl: string
  /**
   * One-time enrollment grant from the pairing payload, presented to the relay
   * as `clara.auth.<grant>`. A local `ws://` hub needs none.
   */
  grant?: string
  enrollId: string
  enrollToken: string
  harnessId: string
  kind: string
  label: string
  adapterId: string
  key: string
  adapterVersion: string
  harnessVersion?: string
  capabilities: Record<string, unknown>
  /** Override the detected host report; tests use it to stay deterministic. */
  host?: AdapterHostIdentity
  timeoutMs?: number
}

/**
 * Turn a failed enrollment into the next step a person can act on. The adapter
 * is not paired, so restarting it cannot repair the install: a new pairing code
 * is the only recovery.
 */
export function enrollmentFailure(input: {
  name: string
  label: string
  entry: string
  wsUrl: string
  configPath: string
  logPath: string
  cause: unknown
}): Error {
  const reason = describeError(input.cause)
  const unreachable = isConnectionFailure(input.cause)
  return new Error(
    [
      unreachable
        ? `The ${input.label} adapter could not reach the hub at ${input.wsUrl}: ${reason}.`
        : `The ${input.label} adapter could not enroll: ${reason}.`,
      'It is not paired yet; the saved configuration is incomplete.',
      unreachable
        ? 'Start the hub on the hub host, then install again with a fresh pairing code:'
        : 'Get a fresh pairing code and install again:',
      `  ${adapterInstallCommand(input.name, input.entry)}`,
      `Config: ${input.configPath}`,
      `Log: ${input.logPath}`,
    ].join('\n'),
    { cause: input.cause }
  )
}

/**
 * Opens the one-time enrollment connection, sends the stable harness identity,
 * and waits for the hub to create or reuse the connection. The returned
 * `relayGrant` is the adapter's long-lived credential for AdapterTransport.
 */
export async function enrollAdapter(input: EnrollmentInput): Promise<AdapterEnrolledState> {
  if (!isLocalHubUrl(input.wsUrl) && !input.grant) {
    // Enrollment grants are minted with the pairing code; an old code has no
    // grant and the relay would refuse the upgrade anyway.
    throw new Error(REINSTALL_GRANT_MESSAGE)
  }
  const host = input.host ?? (await readHostIdentity())
  const protocols = input.grant
    ? [RELAY_SUBPROTOCOL, `${RELAY_ROLE_PREFIX}client`, `${RELAY_AUTH_PREFIX}${input.grant}`]
    : undefined
  const socket = new WebSocket(input.wsUrl, protocols)
  const sid = bytesToBase64Url(randomBytes(16))
  const clientNonce = bytesToBase64Url(randomBytes(16))
  let ephemeral: Awaited<ReturnType<typeof generateEphemeralKeyPair>> | undefined
  let keys: V4SessionKeys | undefined
  let sendSeq = 0
  const receive = new ReplayGuard()
  let settled = false
  let connected = false
  let helloReceived = false
  let messageChain: Promise<void> = Promise.resolve()

  const timeout = setTimeout(() => {
    if (settled) return
    settled = true
    socket.terminate()
    reject(
      new Error(
        `The hub did not answer the enrollment at ${input.wsUrl} ` +
          `(socket ${connected ? 'connected' : 'not connected'}, ` +
          `hub hello ${helloReceived ? 'received' : 'missing'})`
      )
    )
  }, input.timeoutMs ?? 15_000)
  timeout.unref()

  let resolve!: (value: AdapterEnrolledState) => void
  let reject!: (cause: unknown) => void
  const result = new Promise<AdapterEnrolledState>((res, rej) => {
    resolve = res
    reject = rej
  })

  const finish = (value: AdapterEnrolledState) => {
    if (settled) return
    settled = true
    clearTimeout(timeout)
    socket.close(1000, 'enrolled')
    resolve(value)
  }
  const fail = (cause: unknown) => {
    if (settled) return
    settled = true
    clearTimeout(timeout)
    socket.close(1000, 'enrollment failed')
    reject(cause)
  }

  const send = async (payload: unknown) => {
    if (!keys) throw new Error('The enrollment connection is not authenticated')
    const seq = sendSeq
    sendSeq += 1
    const box = await seal(keys.c2s, { sid, direction: 'c2s', seq }, utf8(JSON.stringify(payload)))
    socket.send(
      JSON.stringify({ t: 'sealed', v: PROTOCOL_VERSION, sid, seq, iv: box.iv, ct: box.ct })
    )
  }

  socket.on('open', () => {
    connected = true
    void (async () => {
      ephemeral = await generateEphemeralKeyPair()
      if (settled) return
      socket.send(
        JSON.stringify({
          t: 'hello',
          v: PROTOCOL_VERSION,
          sid,
          nonce: clientNonce,
          role: 'client',
          eph: ephemeral.publicKey,
          adapter: true,
          enrollId: input.enrollId,
        })
      )
    })().catch(fail)
  })

  socket.on('message', (data) => {
    const text = data.toString()
    messageChain = messageChain
      .then(async () => {
        let parsed: unknown
        try {
          parsed = JSON.parse(text)
        } catch {
          return
        }

        if (isHubHelloFrameV4(parsed)) {
          if (parsed.sid !== sid) return
          if (!ephemeral) {
            fail(new Error('The hub did not send a v4 handshake'))
            return
          }
          helloReceived = true
          const handshake = {
            staticKey: input.enrollToken,
            sid,
            nonceC: clientNonce,
            nonceS: parsed.nonce,
            ephC: ephemeral.publicKey,
            ephS: parsed.eph,
            privateKey: ephemeral.privateKey,
            peerPublicKey: parsed.eph,
          }
          if (!(await verifyV4HelloMac({ ...handshake, mac: parsed.mac }))) {
            fail(new Error('The hub hello MAC did not verify'))
            return
          }
          const material = await deriveV4SessionKeys(handshake)
          keys = material.keys
          ephemeral = undefined
          await send({
            type: 'adapter.enroll',
            id: input.enrollId,
            harnessId: input.harnessId,
            kind: input.kind,
            label: input.label,
            credentialId: input.adapterId,
            key: input.key,
            adapterVersion: input.adapterVersion,
            protocolVersion: HARNESS_PROTOCOL_VERSION,
            ...(input.harnessVersion ? { harnessVersion: input.harnessVersion } : {}),
            capabilities: input.capabilities,
            ...(host ? { host } : {}),
          })
          return
        }

        if (isErrorFrame(parsed)) {
          if (parsed.sid !== sid) return
          fail(new Error(parsed.message))
          return
        }

        if (!isSealedFrame(parsed) || parsed.sid !== sid || !keys) return
        receive.check(parsed.seq)
        const plaintext = await open(
          keys.s2c,
          { sid, direction: 's2c', seq: parsed.seq },
          { iv: parsed.iv, ct: parsed.ct }
        )
        const payload = JSON.parse(new TextDecoder().decode(plaintext)) as ClaraState | AdapterState
        if (payload.type === 'adapter.enrolled') finish(payload)
      })
      .catch(fail)
  })

  socket.on('error', (cause) => {
    const detail = describeError(cause)
    const hint = isConnectionFailure(cause)
      ? `\nCheck that the hub is running on the hub host and that this machine can reach ${input.wsUrl}. ` +
        'If the hub runs in Docker or on another machine, use the relay or a Docker/LAN address from the hub panel.'
      : ''
    fail(new Error(`Could not reach the hub at ${input.wsUrl}: ${detail}${hint}`))
  })
  socket.on('unexpected-response', (request, response) => {
    response.resume()
    // The relay verifies the enrollment grant before the upgrade. A 401 means
    // the code expired or was already used; only a new pairing code helps.
    if (response.statusCode === 401) fail(new Error(REINSTALL_GRANT_MESSAGE))
    else fail(new Error(`The relay refused the enrollment (${response.statusCode})`))
    request.destroy()
  })
  socket.on('close', (code, reason) => {
    if (!settled) {
      fail(
        new Error(
          `The hub closed the enrollment connection at ${input.wsUrl} ` +
            `(${code} ${reason.toString() || 'no reason'}; socket ${connected ? 'connected' : 'not connected'}, ` +
            `hub hello ${helloReceived ? 'received' : 'missing'})`
        )
      )
    }
  })

  return result
}
