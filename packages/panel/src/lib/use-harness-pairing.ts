import { useCallback, useEffect, useRef, useState } from 'react'
import {
  buildAdapterInstallLink,
  decodeHarnessPairingCode,
  parseAdapterInstallLink,
  type AdapterInstallJob,
  type AdapterInstallMethod,
  type AdapterInstallOffer,
  type PanelHarness,
  type PanelHarnessPairing,
  type PanelInstallDockerContainer,
  type PanelInstallHostInput,
  type PanelInstallInfo,
  type PanelInstallSshHost,
  type PanelInstallRegistryCandidate,
  type PanelLocalAddress,
  type PanelSnapshot,
  type PanelSshForwardTarget,
  type PanelSshLink,
} from '@clara/shared-types'
import {
  HARNESS_KINDS,
  availableConnectionModes,
  buildDirectSocketUrl,
  defaultHarnessConnectionMode,
  directAddressCandidates,
  findHarnessPairingConnection,
  harnessBinaryConfig,
  harnessConnectionMethod,
  harnessConnectionTransport,
  harnessTargetOptions,
  implicitLoopbackDirect,
  type HarnessConnectionMode,
  type HarnessTargetChoice,
  type HarnessTransportMode,
} from './harness-pairing.ts'
import {
  startInstallJob,
  cancelInstallJob,
  createAdapterOffer,
  fetchDetectedHarnesses,
  fetchInstallInfo,
  fetchInstallJob,
  fetchInstallTargets,
  installCandidate,
  installCandidates,
  installManifest,
  registryCommand,
  registryError,
} from './install.ts'
import { findFeature } from './feature-control.ts'
import { getPanelHubClient } from './hub-api.ts'
import { usePanelRuntime } from './runtime-context.ts'
import { fetchSshLinks } from './ssh-links.ts'

/** Sentinel select value: the complete direct URL comes from host and port inputs. */
export const MANUAL_WS_URL = '__manual__'

type HarnessPairingPending = 'create' | 'install' | 'close'

export type HarnessPairingFlow = {
  /** First-run setup: start on the hub machine and keep other targets in Advanced. */
  guided: boolean
  /** Harness kinds installed on the hub machine. */
  detected: string[]
  kind: string
  targetOptions: HarnessTargetChoice[]
  target?: HarnessTargetChoice
  targetId: string
  transport: HarnessTransportMode
  connectionMode: HarnessConnectionMode
  connectionModes: HarnessConnectionMode[]
  pairing?: AdapterInstallOffer['pairing']
  offer?: AdapterInstallOffer
  connection?: PanelHarness
  job?: AdapterInstallJob
  expired: boolean
  imported: boolean
  step: 1 | 2
  info?: PanelInstallInfo
  infoLoading: boolean
  infoError?: string
  targetsError?: string
  sshError?: string
  dockerError?: string
  installAvailable: boolean
  registryCandidates: PanelInstallRegistryCandidate[]
  autoInstall: boolean
  canContinue: boolean
  canInstall: boolean
  directCandidates: PanelLocalAddress[]
  directImplicit: boolean
  showWebSocket: boolean
  wsChoice: string
  wsHost: string
  wsPort: string
  wsUrl: string
  defaultWsPort: number
  manualWebSocket: boolean
  containerUrl?: string
  notice?: string
  containers: PanelInstallDockerContainer[]
  sshLinks: PanelSshLink[]
  sshHostname: string
  sshUser: string
  sshPort: string
  forwardPort: string
  opencodeUrl: string
  binaryPath: string
  pending?: HarnessPairingPending
  error?: string
  setKind: (kind: string) => void
  setTargetId: (id: string) => void
  setConnectionMode: (mode: HarnessConnectionMode) => void
  setSshHostname: (value: string) => void
  setSshUser: (value: string) => void
  setSshPort: (value: string) => void
  setForwardPort: (value: string) => void
  setOpencodeUrl: (value: string) => void
  setBinaryPath: (value: string) => void
  setWsChoice: (value: string) => void
  setWsHost: (value: string) => void
  setWsPort: (value: string) => void
  refreshInfo: () => Promise<void>
  begin: () => Promise<void>
  install: () => Promise<void>
  cancelInstall: () => Promise<void>
  close: () => Promise<void>
  startOver: () => Promise<void>
  reportError: (message: string) => void
}

/**
 * Drives the harness pairing modal. A target describes where the adapter runs;
 * the connection mode decides how it reaches the hub. Relay is always present,
 * Direct appears when the target can reach a hub listener, and SSH reverse
 * forward is available for every SSH target.
 */
export function useHarnessPairing({
  open,
  snapshot,
  now,
  onChanged,
  onClose,
  initialCode,
  guided = false,
}: {
  open: boolean
  snapshot: PanelSnapshot
  now: number
  onChanged: () => void
  onClose?: () => void
  initialCode?: string
  guided?: boolean
}): HarnessPairingFlow {
  const runtime = usePanelRuntime()
  const defaultTransport = runtime.defaultTransport ?? 'local'
  const containerUrl = snapshot.local.containerUrl
  const detectedAddresses = snapshot.local.addresses ?? []
  const defaultWsPort = snapshot.local.port
  const relayUsable = snapshot.relay.configured && findFeature(snapshot.controls, 'relay').effective

  const [kind, setKindState] = useState('')
  const [targetId, setTargetIdState] = useState('')
  const [connectionChoice, setConnectionChoice] = useState<HarnessConnectionMode>()
  const [registryId, setRegistryIdState] = useState<string>()
  const [offer, setOffer] = useState<AdapterInstallOffer>()
  const [connection, setConnection] = useState<PanelHarness>()
  const [job, setJob] = useState<AdapterInstallJob>()
  const [pending, setPending] = useState<HarnessPairingPending>()
  const [error, setError] = useState<string>()
  const [imported, setImported] = useState(false)

  const [info, setInfo] = useState<PanelInstallInfo>()
  const [detected, setDetected] = useState<string[]>([])
  const [infoLoading, setInfoLoading] = useState(false)
  const [infoError, setInfoError] = useState<string>()
  const [targetsError, setTargetsError] = useState<string>()
  const [sshError, setSshError] = useState<string>()
  const [dockerError, setDockerError] = useState<string>()
  const [containers, setContainers] = useState<PanelInstallDockerContainer[]>([])
  const [deviceSshHosts, setDeviceSshHosts] = useState<PanelInstallSshHost[]>([])
  const [sshLinks, setSshLinks] = useState<PanelSshLink[]>([])
  const [sshHostname, setSshHostname] = useState('')
  const [sshUser, setSshUser] = useState('')
  const [sshPort, setSshPort] = useState('')
  const [forwardPort, setForwardPort] = useState('')
  const [opencodeUrl, setOpencodeUrl] = useState('')
  const [binaryPath, setBinaryPath] = useState('')
  const [wsChoice, setWsChoiceState] = useState('')
  const [wsHost, setWsHost] = useState('')
  const [wsPort, setWsPortState] = useState('')

  const onChangedRef = useRef(onChanged)
  useEffect(() => {
    onChangedRef.current = onChanged
  }, [onChanged])

  const loadingRef = useRef(false)
  const loadInfo = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    setInfoLoading(true)
    setInfoError(undefined)
    try {
      setInfo(await fetchInstallInfo())
    } catch (cause) {
      setInfoError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      loadingRef.current = false
      setInfoLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void loadInfo()
  }, [loadInfo, open])

  useEffect(() => {
    if (!open) return
    let active = true
    setTargetsError(undefined)
    setSshError(undefined)
    setDockerError(undefined)
    void fetchSshLinks()
      .then((value) => {
        if (active) setSshLinks(value.links)
      })
      .catch(() => {
        // Manual SSH entry remains available when the hub link list cannot load.
      })
    void fetchDetectedHarnesses().then((kinds) => {
      if (!active) return
      setDetected(kinds)
      if (guided && kinds[0]) setKindState((current) => current || kinds[0]!)
    })
    void fetchInstallTargets()
      .then((value) => {
        if (!active) return
        setContainers(value.docker.containers)
        setDeviceSshHosts(value.ssh.hosts)
        setSshError(value.ssh.available ? undefined : value.ssh.reason)
        setDockerError(value.docker.available ? undefined : value.docker.reason)
      })
      .catch((cause: unknown) => {
        if (active) setTargetsError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      active = false
    }
  }, [open, guided])

  const reset = useCallback(() => {
    setOffer(undefined)
    setConnection(undefined)
    setJob(undefined)
    setPending(undefined)
    setError(undefined)
    setImported(false)
  }, [])

  useEffect(() => {
    if (!open) return
    reset()
  }, [open, reset])

  const installAvailable = info?.available === true

  useEffect(() => {
    if (guided && installAvailable) setTargetIdState((current) => current || 'local-host')
  }, [guided, installAvailable])

  const targetOptions = harnessTargetOptions({
    hasInstall: installAvailable,
    containers,
    deviceSshHosts,
    sshLinks,
  })
  const target = targetOptions.find((option) => option.id === targetId)

  const directCandidates = target
    ? directAddressCandidates({
        targetKind: target.kind,
        detected: detectedAddresses,
        containers,
        ...(target.container ? { container: target.container } : {}),
        port: defaultWsPort,
        dockerReachable: (snapshot.local.access ?? 'loopback') !== 'loopback',
      })
    : []
  const directImplicit = target
    ? implicitLoopbackDirect({
        targetKind: target.kind,
        panelLocal: defaultTransport === 'local',
        hubUrl: snapshot.local.url,
      })
    : false
  const directAvailable = Boolean(target) && (directImplicit || directCandidates.length > 0)
  const manualSsh = target?.kind === 'ssh-manual'
  const sshPortText = sshPort.trim()
  const sshPortNumber = sshPortText ? Number(sshPortText) : undefined
  const sshPortValid =
    sshPortNumber === undefined ||
    (Number.isInteger(sshPortNumber) && sshPortNumber >= 1 && sshPortNumber <= 65_535)
  const sshHostReady = manualSsh
    ? sshHostname.trim().length > 0 && sshPortValid
    : target?.kind === 'ssh-device' || target?.kind === 'ssh-link'
      ? Boolean(target.alias || target.hostname)
      : false
  const forwardPortText = forwardPort.trim()
  const forwardPortValue = forwardPortText ? Number(forwardPortText) : undefined
  const forwardPortValid =
    forwardPortValue === undefined ||
    (/^\d+$/.test(forwardPortText) &&
      Number.isInteger(forwardPortValue) &&
      forwardPortValue >= 1 &&
      forwardPortValue <= 65_535)
  const forwardPortNumber = forwardPortValid ? forwardPortValue : undefined
  const connectionModes = target
    ? availableConnectionModes({ target, directAvailable, relayUsable })
    : relayUsable
      ? (['relay'] as HarnessConnectionMode[])
      : []
  const defaultMode = target
    ? defaultHarnessConnectionMode({
        target,
        directAvailable,
        panelLocal: defaultTransport === 'local',
        relayUsable,
      })
    : 'relay'
  const connectionMode =
    connectionChoice && connectionModes.includes(connectionChoice)
      ? connectionChoice
      : connectionModes.includes(defaultMode)
        ? defaultMode
        : (connectionModes[0] ?? defaultMode)
  const connectionModeValid = connectionModes.includes(connectionMode)
  const transport: HarnessTransportMode = target
    ? harnessConnectionTransport({ connectionMode, target })
    : 'relay'
  const method: AdapterInstallMethod | undefined = target
    ? harnessConnectionMethod(target)
    : undefined

  const sshForwardMode = connectionMode === 'forward'
  const forwardPortInvalid = sshForwardMode && !forwardPortValid
  const directMode = connectionMode === 'direct'
  const targetReady =
    target === undefined
      ? false
      : target.kind === 'container'
        ? Boolean(target.container)
        : target.kind === 'ssh-device' || target.kind === 'ssh-link' || target.kind === 'ssh-manual'
          ? sshHostReady
          : true

  const selectedDetectedUrl =
    directCandidates.find((candidate) => candidate.url === wsChoice)?.url ??
    directCandidates[0]?.url ??
    ''
  const manualWebSocket = wsChoice === MANUAL_WS_URL
  const wsUrl = directImplicit
    ? snapshot.local.url
    : manualWebSocket
      ? (buildDirectSocketUrl(wsHost, wsPort || String(defaultWsPort), snapshot.local.url) ?? '')
      : selectedDetectedUrl
  const showWebSocket =
    Boolean(target) && directMode && !directImplicit && directCandidates.length > 0
  const wsReady = !directMode || directImplicit || (showWebSocket && wsUrl.length > 0)

  const pairing = offer?.pairing
  const step: 1 | 2 = pairing ? 2 : 1
  const registryCandidates = installCandidates(info, kind)

  useEffect(() => {
    if (!open || !kind) return
    const candidates = installCandidates(info, kind)
    setRegistryIdState((current) => {
      if (current && candidates.some((candidate) => candidate.registryId === current)) {
        return current
      }
      return (
        candidates.find((candidate) => candidate.selected)?.registryId ?? candidates[0]?.registryId
      )
    })
  }, [info, kind, open])

  const manifest = installManifest(info, kind, registryId)
  const autoInstall =
    Boolean(method && targetReady) && !snapshot.controls.stopped && Boolean(manifest)

  const canContinue =
    !snapshot.controls.stopped &&
    installAvailable &&
    Boolean(kind) &&
    Boolean(target) &&
    targetReady &&
    Boolean(manifest) &&
    connectionModeValid &&
    sshPortValid &&
    !forwardPortInvalid &&
    wsReady

  const canInstall =
    Boolean(offer?.manifest && pairing && method && targetReady) &&
    !snapshot.controls.stopped &&
    job?.state !== 'running'

  const notice = snapshot.controls.stopped
    ? 'External connections are off. Turn them on from Overview before pairing an adapter.'
    : info && !info.available
      ? info.reason
      : kind && info && !manifest
        ? (registryError(info, kind) ?? 'No adapter release is published for this harness.')
        : undefined

  const expiresAt = pairing ? Date.parse(pairing.expiresAt) : Number.NaN
  const expired =
    pairing !== undefined &&
    connection === undefined &&
    Number.isFinite(expiresAt) &&
    expiresAt <= now

  useEffect(() => {
    if (!pairing || connection) return
    const found = findHarnessPairingConnection(pairing, snapshot.harnesses)
    if (!found) return
    setConnection(found)
    onChangedRef.current()
  }, [connection, pairing, snapshot.harnesses])

  const importedRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!open) {
      importedRef.current = undefined
      return
    }
    if (!initialCode || !info) return
    if (importedRef.current === initialCode) return

    const code = parseAdapterInstallLink(initialCode) ?? initialCode
    const payload = decodeHarnessPairingCode(code)
    if (!payload) {
      importedRef.current = initialCode
      setError('The link did not contain a valid adapter pairing code.')
      return
    }

    const label = HARNESS_KINDS.find((item) => item.kind === payload.kind)?.label ?? payload.kind
    const importedManifest = installManifest(info, payload.kind)
    const command = registryCommand(info, payload.kind, code)
    const importedPairing: PanelHarnessPairing = {
      id: payload.enrollId,
      kind: payload.kind,
      label,
      code,
      transport: payload.room === 'local' ? 'local' : 'relay',
      wsUrl: payload.wsUrl,
      room: payload.room,
      fingerprint: payload.fingerprint,
      expiresAt: new Date(payload.expiresAt).toISOString(),
      createdAt: new Date().toISOString(),
    }

    setKindState(payload.kind)
    setImported(true)
    setOffer({
      pairing: importedPairing,
      ...(importedManifest ? { manifest: importedManifest } : {}),
      ...(command ? { command } : {}),
      deepLink: buildAdapterInstallLink(code, payload.kind),
    })
    setConnection(undefined)
    setJob(undefined)
    setError(
      importedManifest ? undefined : 'The adapter release for this pairing code is unavailable.'
    )
    importedRef.current = initialCode
  }, [info, initialCode, open])

  const jobId = job?.id
  const running = job?.state === 'running'
  useEffect(() => {
    if (!jobId || !running) return
    let active = true
    const timer = window.setInterval(() => {
      void fetchInstallJob(jobId)
        .then((next) => {
          if (!active) return
          setJob(next)
          if (next.state !== 'running') onChangedRef.current()
        })
        .catch((cause: unknown) => {
          if (active) setError(cause instanceof Error ? cause.message : String(cause))
        })
    }, 1_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [jobId, running])

  const sshHostInput = (): PanelInstallHostInput | undefined => {
    if (!target) return undefined
    if (target.kind === 'ssh-device' || target.kind === 'ssh-link') {
      if (target.alias) return { alias: target.alias }
      if (!target.hostname) return undefined
      return {
        hostname: target.hostname,
        ...(target.user ? { user: target.user } : {}),
        ...(target.port !== undefined ? { port: target.port } : {}),
      }
    }
    if (target.kind === 'ssh-manual') {
      const hostname = sshHostname.trim()
      if (!hostname) return undefined
      return {
        hostname,
        ...(sshUser.trim() ? { user: sshUser.trim() } : {}),
        ...(sshPortNumber !== undefined ? { port: sshPortNumber } : {}),
      }
    }
    return undefined
  }

  const forwardTarget = (): PanelSshForwardTarget | undefined => {
    const input = sshHostInput()
    if (!input) return undefined
    return {
      ...input,
      ...(forwardPortNumber !== undefined ? { remotePort: forwardPortNumber } : {}),
    }
  }

  const startInstall = async (targetOffer: AdapterInstallOffer) => {
    if (snapshot.controls.stopped || !method) return
    if (!targetOffer.manifest || !targetReady || job?.state === 'running') return
    setPending('install')
    setError(undefined)
    try {
      const hostInput = method === 'ssh' ? sshHostInput() : undefined
      if (method === 'ssh' && !hostInput) {
        throw new Error('Choose an SSH host for the install.')
      }
      const sourceRegistryId = targetOffer.registryId ?? registryId
      const next = await startInstallJob({
        kind: targetOffer.pairing.kind,
        method,
        pairingCode: targetOffer.pairing.code,
        ...(hostInput ? { host: hostInput } : {}),
        ...(method === 'docker' && target?.container ? { container: target.container } : {}),
        ...(targetOffer.pairing.kind === 'opencode' && opencodeUrl.trim()
          ? { opencodeUrl: opencodeUrl.trim() }
          : {}),
        ...(harnessBinaryConfig(targetOffer.pairing.kind) && binaryPath.trim()
          ? { harnessPath: binaryPath.trim() }
          : {}),
        ...(sourceRegistryId ? { registryId: sourceRegistryId } : {}),
      })
      setJob(next)
      setConnection(undefined)
      onChangedRef.current()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const begin = async () => {
    if (pending || !canContinue || !target) return
    setPending('create')
    setError(undefined)
    try {
      const selected = installCandidate(info, kind, registryId)
      const forward = sshForwardMode ? forwardTarget() : undefined
      const next = await createAdapterOffer({
        kind,
        ...(method ? { method } : {}),
        transport,
        ...(selected ? { registryId: selected.registryId } : {}),
        ...(directMode && !directImplicit && wsUrl ? { wsUrl } : {}),
        ...(forward ? { forward } : {}),
        ...(kind === 'opencode' && opencodeUrl.trim() ? { opencodeUrl: opencodeUrl.trim() } : {}),
        ...(harnessBinaryConfig(kind) && binaryPath.trim()
          ? { harnessPath: binaryPath.trim() }
          : {}),
      })
      setImported(false)
      setOffer(next)
      setJob(undefined)
      setConnection(undefined)
      onChangedRef.current()
      if (autoInstall) await startInstall(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPending(undefined)
    }
  }

  const install = async () => {
    if (pending || !canInstall || !offer) return
    await startInstall(offer)
  }

  const cancelInstall = async () => {
    if (!job || job.state !== 'running') return
    setError(undefined)
    try {
      await cancelInstallJob(job.id)
      setJob({ ...job, state: 'cancelled', lines: [...job.lines, 'Cancelling the install…'] })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const dispose = async (): Promise<boolean> => {
    if (job?.state === 'running') {
      await cancelInstallJob(job.id).catch(() => undefined)
    }
    if (!pairing || connection) return true
    setPending('close')
    setError(undefined)
    try {
      await getPanelHubClient().harness.pairing.cancel({ id: pairing.id })
      onChangedRef.current()
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setPending(undefined)
      return false
    }
  }

  const clearSelection = () => {
    setKindState((guided && detected[0]) || '')
    setTargetIdState(guided && installAvailable ? 'local-host' : '')
    setConnectionChoice(undefined)
    setRegistryIdState(undefined)
    setSshHostname('')
    setSshUser('')
    setSshPort('')
    setForwardPort('')
    setOpencodeUrl('')
    setBinaryPath('')
    setWsChoiceState('')
    setWsHost('')
    setWsPortState('')
  }

  const close = async () => {
    if (pending) return
    if (!(await dispose())) return
    reset()
    clearSelection()
    onClose?.()
  }

  const startOver = async () => {
    if (pending) return
    if (!(await dispose())) return
    reset()
  }

  const setTargetId = (id: string) => {
    setTargetIdState(id)
    setConnectionChoice(undefined)
    setWsChoiceState('')
    setWsHost('')
    setWsPortState('')
    setError(undefined)
  }

  const setKind = (next: string) => {
    setKindState(next)
    setRegistryIdState(undefined)
    setError(undefined)
  }

  const setWsChoice = (value: string) => {
    setWsChoiceState(value)
    if (value === MANUAL_WS_URL) {
      setWsPortState((current) => current || String(defaultWsPort))
    }
  }

  return {
    guided,
    detected,
    kind,
    targetOptions,
    ...(target ? { target } : {}),
    targetId,
    transport,
    connectionMode,
    connectionModes,
    ...(pairing ? { pairing } : {}),
    ...(offer ? { offer } : {}),
    ...(connection ? { connection } : {}),
    ...(job ? { job } : {}),
    expired,
    imported,
    step,
    ...(info ? { info } : {}),
    infoLoading,
    ...(infoError ? { infoError } : {}),
    ...(targetsError ? { targetsError } : {}),
    ...(sshError ? { sshError } : {}),
    ...(dockerError ? { dockerError } : {}),
    installAvailable,
    registryCandidates,
    autoInstall,
    canContinue,
    canInstall,
    directCandidates,
    directImplicit,
    showWebSocket,
    wsChoice,
    wsHost,
    wsPort,
    wsUrl,
    defaultWsPort,
    manualWebSocket,
    ...(containerUrl ? { containerUrl } : {}),
    ...(notice ? { notice } : {}),
    containers,
    sshLinks,
    sshHostname,
    sshUser,
    sshPort,
    forwardPort,
    opencodeUrl,
    binaryPath,
    ...(pending ? { pending } : {}),
    ...(error ? { error } : {}),
    setKind,
    setTargetId,
    setConnectionMode: setConnectionChoice,
    setSshHostname,
    setSshUser,
    setSshPort,
    setForwardPort,
    setOpencodeUrl,
    setBinaryPath,
    setWsChoice,
    setWsHost,
    setWsPort: setWsPortState,
    refreshInfo: loadInfo,
    begin,
    install,
    cancelInstall,
    close,
    startOver,
    reportError: setError,
  }
}
