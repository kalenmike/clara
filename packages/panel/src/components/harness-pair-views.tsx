import { useState, type ReactNode } from 'react'
import {
  ArrowsLeftRightIcon,
  CaretRightIcon,
  CheckIcon,
  CircleNotchIcon,
  GlobeIcon,
  WifiHighIcon,
  XIcon,
} from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Input } from '@clara/ui/components/input'
import { Select, SelectItem, SelectTrigger, SelectValue } from '@clara/ui/components/select'
import {
  harnessHostSummary,
  type AdapterInstallJob,
  type AdapterInstallOffer,
  type PanelLocalAddress,
} from '@clara/shared-types'
import {
  HARNESS_KINDS,
  harnessBinaryConfig,
  harnessPairingTransportLabel,
  type HarnessConnectionMode,
  type HarnessTargetChoice,
} from '../lib/harness-pairing.ts'
import { formatRelative } from '../lib/format.ts'
import { MANUAL_WS_URL, type HarnessPairingFlow } from '../lib/use-harness-pairing.ts'
import { HarnessLogo } from './harness-logo.tsx'
import { HarnessSelectContent } from './harness-select-portal.tsx'
import { HarnessTargetPicker } from './harness-target-picker.tsx'
import { CopyButton } from '@clara/ui/patterns/copy-button'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

const DETAIL_LABEL = 'text-[10px] font-semibold tracking-wide text-muted-foreground uppercase'
const DETAIL_CODE = 'block break-all rounded-md bg-muted p-2 font-mono text-[11px] text-foreground'

export function HarnessPairHeader({
  pending,
  onClose,
}: {
  pending: HarnessPairingFlow['pending']
  onClose: () => void
}) {
  return (
    <header className="panel-setup-head">
      <div className="min-w-0">
        <div className="text-muted-foreground text-[10px] font-semibold tracking-[0.08em] uppercase">
          Harnesses
        </div>
        <h2 id="panel-harness-pair-title" className="mt-0.5 text-base font-semibold">
          Pair a harness
        </h2>
        <p className="text-muted-foreground mt-1 text-xs">
          Pair an adapter from the machine that runs the harness
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClose}
        aria-label="Close harness pairing"
        disabled={pending !== undefined}
        className="shrink-0"
      >
        {pending === 'close' ? (
          <CircleNotchIcon className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <XIcon className="size-4" aria-hidden="true" />
        )}
      </Button>
    </header>
  )
}

export function HarnessPairContent({ flow, now }: { flow: HarnessPairingFlow; now: number }) {
  return (
    <div className="space-y-4">
      {flow.error ? <Notice tone="danger">{flow.error}</Notice> : null}
      {flow.infoError ? <Notice tone="danger">{flow.infoError}</Notice> : null}
      {flow.notice ? <Notice>{flow.notice}</Notice> : null}
      {flow.step === 1 ? <SetupStep flow={flow} /> : <OfferStep flow={flow} now={now} />}
    </div>
  )
}

function SetupStep({ flow }: { flow: HarnessPairingFlow }) {
  // Guided setup already chose the hub machine, so other targets can wait.
  const targetInAdvanced = flow.guided && flow.installAvailable
  return (
    <div className="space-y-4">
      <HarnessCards flow={flow} />
      {targetInAdvanced ? null : <TargetFields flow={flow} />}
      <AdvancedFields flow={flow} showTarget={targetInAdvanced} />
    </div>
  )
}

function HarnessCards({ flow }: { flow: HarnessPairingFlow }) {
  const found = (kind: string) => flow.detected.includes(kind)
  const kinds = [...HARNESS_KINDS].sort((a, b) => Number(found(b.kind)) - Number(found(a.kind)))
  return (
    <div>
      <p className="text-[11px] font-medium text-foreground">Harness</p>
      <p className="mt-0.5 text-[10px] text-muted-foreground">
        Choose the agent harness that runs on the target machine
      </p>
      <div role="radiogroup" aria-label="Harness" className="mt-2 grid gap-2 sm:grid-cols-3">
        {kinds.map((item) => {
          const active = flow.kind === item.kind
          return (
            <Button
              key={item.kind}
              type="button"
              variant="ghost"
              role="radio"
              aria-checked={active}
              onClick={() => flow.setKind(item.kind)}
              className={`flex h-auto cursor-pointer items-center justify-between gap-2 rounded-lg border p-2.5 text-left font-normal transition active:translate-y-0 ${
                active ? 'border-primary state-selected' : 'border-border hover:state-hover'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <HarnessLogo kind={item.kind} className="size-5" />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-semibold text-foreground">
                    {item.label}
                  </span>
                  {found(item.kind) ? (
                    <span className="block truncate text-[10px] text-muted-foreground">
                      Found on the hub machine
                    </span>
                  ) : null}
                </span>
              </span>
              {active ? (
                <CheckIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              ) : null}
            </Button>
          )
        })}
      </div>
    </div>
  )
}

function TargetFields({ flow }: { flow: HarnessPairingFlow }) {
  return (
    <FieldGroup label="Target" description="Choose the machine you are connecting the hub to">
      <HarnessTargetPicker
        options={flow.targetOptions}
        value={flow.targetId}
        onChange={flow.setTargetId}
      />
      <TargetAvailabilityNotes flow={flow} />
      {flow.target?.kind === 'ssh-manual' ? <SshManualFields flow={flow} /> : null}
    </FieldGroup>
  )
}

function TargetAvailabilityNotes({ flow }: { flow: HarnessPairingFlow }) {
  return (
    <>
      {flow.targetsError ? (
        <span className="mt-1.5 block text-[10px] text-muted-foreground">
          Install targets could not be listed: {flow.targetsError}
        </span>
      ) : null}
      {flow.sshError ? (
        <span className="mt-1.5 block text-[10px] text-muted-foreground">
          SSH targets are unavailable: {flow.sshError}
        </span>
      ) : null}
      {flow.dockerError ? (
        <span className="mt-1.5 block text-[10px] text-muted-foreground">
          Docker targets are unavailable: {flow.dockerError}
        </span>
      ) : null}
    </>
  )
}

function SshManualFields({ flow }: { flow: HarnessPairingFlow }) {
  const port = flow.sshPort.trim()
  const portInvalid =
    port.length > 0 && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65_535)
  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-[10px] font-medium text-muted-foreground">SSH connection</p>
      <div className="grid grid-cols-3 gap-2">
        <Input
          value={flow.sshHostname}
          onChange={(event) => flow.setSshHostname(event.target.value)}
          placeholder="server.example"
          aria-label="SSH hostname or IP"
          spellCheck={false}
          className="font-mono text-xs"
        />
        <Input
          value={flow.sshUser}
          onChange={(event) => flow.setSshUser(event.target.value)}
          placeholder="user"
          aria-label="SSH user"
          spellCheck={false}
          className="font-mono text-xs"
        />
        <Input
          value={flow.sshPort}
          onChange={(event) => flow.setSshPort(event.target.value)}
          placeholder="22"
          aria-label="SSH port"
          inputMode="numeric"
          className="font-mono text-xs"
        />
      </div>
      <p className="text-[10px] text-muted-foreground">
        {portInvalid
          ? 'The SSH port must be between 1 and 65535.'
          : 'The hub connects with its own SSH configuration and stores only this target, not keys or passphrases.'}
      </p>
    </div>
  )
}

function ConnectionModeFields({ flow }: { flow: HarnessPairingFlow }) {
  return (
    <FieldGroup label="Connection mode">
      <div role="radiogroup" aria-label="Connection mode" className="grid gap-2 sm:grid-cols-3">
        {flow.connectionModes.map((mode) => (
          <ConnectionChoice
            key={mode}
            mode={mode}
            active={flow.connectionMode === mode}
            onSelect={() => flow.setConnectionMode(mode)}
          />
        ))}
      </div>
    </FieldGroup>
  )
}

function ConnectionChoice({
  mode,
  active,
  onSelect,
}: {
  mode: HarnessConnectionMode
  active: boolean
  onSelect: () => void
}) {
  const content =
    mode === 'relay'
      ? {
          icon: <GlobeIcon className="size-4" aria-hidden="true" />,
          title: 'Relay',
          description: 'Works from any network.',
        }
      : mode === 'direct'
        ? {
            icon: <WifiHighIcon className="size-4" aria-hidden="true" />,
            title: 'Direct',
            description: 'A WebSocket address the target can reach.',
          }
        : {
            icon: <ArrowsLeftRightIcon className="size-4" aria-hidden="true" />,
            title: 'SSH reverse forward',
            description: 'Through the hub’s SSH connection to this target.',
          }
  return (
    <Button
      type="button"
      variant="ghost"
      role="radio"
      aria-checked={active}
      onClick={onSelect}
      className={`flex h-auto cursor-pointer items-start justify-start gap-2 rounded-lg border p-2.5 text-left font-normal whitespace-normal transition active:translate-y-0 ${
        active ? 'border-primary state-selected' : 'border-border hover:state-hover'
      }`}
    >
      <span className="mt-0.5 text-foreground">{content.icon}</span>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold text-foreground">{content.title}</span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground">
          {content.description}
        </span>
      </span>
    </Button>
  )
}

function WebSocketField({ flow }: { flow: HarnessPairingFlow }) {
  const candidates = flow.directCandidates
  const detectedValue =
    candidates.find((candidate) => candidate.url === flow.wsChoice)?.url ?? candidates[0]?.url ?? ''
  const selected = flow.manualWebSocket ? MANUAL_WS_URL : detectedValue
  return (
    <div>
      <label className="grid gap-1 text-[11px] font-medium text-foreground">
        WebSocket URL
        <Select value={selected} onValueChange={flow.setWsChoice}>
          <SelectTrigger className="w-full" aria-label="WebSocket URL">
            <SelectValue placeholder="Choose a hub address" />
          </SelectTrigger>
          <HarnessSelectContent>
            {candidates.map((candidate) => (
              <SelectItem key={candidate.url} value={candidate.url}>
                {candidateLabel(candidate)} · {candidate.url}
              </SelectItem>
            ))}
            <SelectItem value={MANUAL_WS_URL}>Enter manually…</SelectItem>
          </HarnessSelectContent>
        </Select>
      </label>
      {flow.manualWebSocket ? (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-[1fr_110px] gap-2">
            <Input
              value={flow.wsHost}
              onChange={(event) => flow.setWsHost(event.target.value)}
              placeholder="hostname or IP"
              aria-label="Hub hostname or IP"
              spellCheck={false}
              className="font-mono text-xs"
            />
            <Input
              value={flow.wsPort}
              onChange={(event) => flow.setWsPort(event.target.value)}
              placeholder={String(flow.defaultWsPort)}
              aria-label="Hub port"
              inputMode="numeric"
              className="font-mono text-xs"
            />
          </div>
          <div>
            <p className="text-[10px] font-medium text-muted-foreground">Complete URL</p>
            <code className={DETAIL_CODE}>{flow.wsUrl || 'Enter a host and port'}</code>
          </div>
        </div>
      ) : null}
      <span className="mt-1.5 block text-[10px] text-muted-foreground">
        The adapter uses this address to reach the hub.
      </span>
    </div>
  )
}

function candidateLabel(candidate: PanelLocalAddress): string {
  if (candidate.scope === 'docker') return 'Docker'
  if (candidate.scope === 'lan') return 'LAN'
  return 'Loopback'
}

function AdvancedFields({ flow, showTarget }: { flow: HarnessPairingFlow; showTarget: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <details
      className="rounded-lg border border-border px-3 py-2.5"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <CaretRightIcon
            className={`size-3 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          <span>Advanced</span>
        </span>
        {flow.target ? (
          <span className="font-normal text-muted-foreground">
            {showTarget ? `${flow.target.label} · ` : ''}
            {connectionModeLabel(flow.connectionMode)}
          </span>
        ) : null}
      </summary>
      <div className="mt-3 space-y-3">
        {showTarget ? <TargetFields flow={flow} /> : null}
        {flow.target ? <ConnectionModeFields flow={flow} /> : null}
        {flow.target && flow.connectionMode === 'forward' && isSshTarget(flow.target) ? (
          <ForwardPortField flow={flow} />
        ) : null}
        {flow.showWebSocket ? <WebSocketField flow={flow} /> : null}
        <HarnessConfigurationFields flow={flow} />
      </div>
    </details>
  )
}

function isSshTarget(target: HarnessTargetChoice): boolean {
  return target.kind === 'ssh-device' || target.kind === 'ssh-link' || target.kind === 'ssh-manual'
}

function ForwardPortField({ flow }: { flow: HarnessPairingFlow }) {
  const port = flow.forwardPort.trim()
  const portInvalid =
    port.length > 0 && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65_535)
  return (
    <label className="grid gap-1 text-[11px] font-medium text-foreground">
      Remote port
      <Input
        value={flow.forwardPort}
        onChange={(event) => flow.setForwardPort(event.target.value)}
        placeholder="8788"
        aria-label="Remote port"
        inputMode="numeric"
        spellCheck={false}
        className="font-mono text-xs"
      />
      <span className="text-[10px] font-normal text-muted-foreground">
        {portInvalid
          ? 'The remote port must be between 1 and 65535.'
          : 'The port on the remote host that forwards adapter traffic. Leave blank to use 8788.'}
      </span>
    </label>
  )
}

function connectionModeLabel(mode: HarnessConnectionMode): string {
  if (mode === 'relay') return 'Relay'
  if (mode === 'direct') return 'Direct'
  return 'SSH reverse forward'
}

function HarnessConfigurationFields({ flow }: { flow: HarnessPairingFlow }) {
  const binary = harnessBinaryConfig(flow.kind)
  return (
    <div className="space-y-3">
      <p className="text-[11px] font-medium text-foreground">Harness Configuration</p>
      {binary ? (
        <label className="grid gap-1 text-[11px] font-medium text-foreground">
          {binary.label} binary path{' '}
          <span className="font-normal text-muted-foreground">(optional)</span>
          <Input
            value={flow.binaryPath}
            onChange={(event) => flow.setBinaryPath(event.target.value)}
            placeholder={binary.placeholder}
            spellCheck={false}
            className="font-mono text-xs"
          />
          <span className="text-[10px] font-normal text-muted-foreground">
            Leave blank to use the default for this harness. Enter a command or a path valid on the
            target machine to override it.
          </span>
        </label>
      ) : null}
      {flow.kind === 'opencode' ? <OpenCodeUrlField flow={flow} /> : null}
      {flow.kind === '' ? (
        <p className="text-[10px] text-muted-foreground">
          Choose a harness to see its configuration.
        </p>
      ) : null}
    </div>
  )
}

function OpenCodeUrlField({ flow }: { flow: HarnessPairingFlow }) {
  return (
    <label className="grid gap-1 text-[11px] font-medium text-foreground">
      OpenCode URL <span className="font-normal text-muted-foreground">(default)</span>
      <Input
        value={flow.opencodeUrl}
        onChange={(event) => flow.setOpencodeUrl(event.target.value)}
        placeholder="http://127.0.0.1:4096"
        spellCheck={false}
        className="font-mono text-xs"
      />
    </label>
  )
}

function FieldGroup({
  label,
  description,
  children,
}: {
  label: string
  description?: string
  children: ReactNode
}) {
  return (
    <div>
      <p className="text-[11px] font-medium text-foreground">{label}</p>
      {description ? (
        <p className="mt-0.5 text-[10px] text-muted-foreground">{description}</p>
      ) : null}
      <div className="mt-2">{children}</div>
    </div>
  )
}

function OfferStep({ flow, now }: { flow: HarnessPairingFlow; now: number }) {
  const offer = flow.offer
  if (!offer) return null
  const harnessLabel =
    HARNESS_KINDS.find((item) => item.kind === offer.pairing.kind)?.label ?? offer.pairing.label
  const connectionLabel = harnessPairingTransportLabel(offer.pairing.transport)

  return (
    <div className="space-y-4">
      {flow.imported ? <ImportedTargetPicker flow={flow} /> : null}

      <div className="flex flex-wrap items-center gap-2">
        <HarnessLogo kind={offer.pairing.kind} className="size-4" />
        <p className="text-[11px] font-medium text-foreground">
          {harnessLabel}
          <span className="mx-1 text-muted-foreground">·</span>
          {connectionLabel}
        </p>
        {flow.imported ? <StatusBadge tone="neutral">From link</StatusBadge> : null}
        {offer.registryId ? (
          <StatusBadge tone="neutral">
            {offer.provider ?? 'clara'} · {offer.registryId}
          </StatusBadge>
        ) : null}
      </div>

      {offer.manifest && flow.autoInstall ? <InstallButton flow={flow} /> : null}
      {flow.job ? <JobLog job={flow.job} onCancel={() => void flow.cancelInstall()} /> : null}

      <div className="space-y-1 text-center">
        <p className="text-[11px] text-muted-foreground">
          Expires {formatRelative(offer.pairing.expiresAt, now)}. It enrolls one adapter.
        </p>
        <p
          className={`flex items-center justify-center gap-1.5 text-[11px] ${
            flow.connection
              ? 'font-medium text-emerald-600 dark:text-emerald-400'
              : 'text-muted-foreground'
          }`}
        >
          {flow.connection ? (
            <>
              <CheckIcon className="size-3.5" aria-hidden="true" />
              Connected · {flow.connection.label}
              {harnessHostSummary(flow.connection.host)
                ? ` on ${harnessHostSummary(flow.connection.host)}`
                : ''}
            </>
          ) : (
            <>
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
              Waiting for the adapter to connect…
            </>
          )}
        </p>
      </div>

      {flow.expired ? (
        <Notice tone="danger">
          This pairing code expired. Create a new one to enroll the adapter.
        </Notice>
      ) : null}

      <PairingDetails offer={offer} />
    </div>
  )
}

function ImportedTargetPicker({ flow }: { flow: HarnessPairingFlow }) {
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-medium text-foreground">Where should the installer run?</p>
      <HarnessTargetPicker
        options={flow.targetOptions.filter((option) => option.kind !== 'byo')}
        value={flow.targetId}
        onChange={flow.setTargetId}
      />
      <TargetAvailabilityNotes flow={flow} />
      {flow.target?.kind === 'ssh-manual' ? <SshManualFields flow={flow} /> : null}
    </div>
  )
}

function InstallButton({ flow }: { flow: HarnessPairingFlow }) {
  const phrase = installTargetPhrase(flow.target)
  const installing =
    flow.pending === 'create' || flow.pending === 'install' || flow.job?.state === 'running'
  const installed = flow.job?.state === 'succeeded'
  const failed = flow.job?.state === 'failed' || flow.job?.state === 'cancelled'

  return (
    <Button
      type="button"
      onClick={() => void flow.install()}
      disabled={
        installing || installed || flow.pending !== undefined || !flow.canInstall || flow.expired
      }
      className="w-full justify-center"
    >
      {installing ? (
        <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
      ) : installed ? (
        <CheckIcon className="size-3.5" aria-hidden="true" />
      ) : null}
      {installing
        ? `Installing ${phrase}`
        : installed
          ? `Installed ${phrase}`
          : failed
            ? `Retry install ${phrase}`
            : `Install ${phrase}`}
    </Button>
  )
}

function PairingDetails({ offer }: { offer: AdapterInstallOffer }) {
  return (
    <details className="rounded-lg border border-border px-3 py-2.5">
      <summary className="cursor-pointer text-[11px] font-medium text-foreground">
        Pairing details
      </summary>
      <div className="mt-3 space-y-3">
        <div className="space-y-1">
          <p className={DETAIL_LABEL}>Connects to</p>
          <code className={DETAIL_CODE}>{offer.pairing.wsUrl}</code>
        </div>
        <div className="space-y-1">
          <p className={DETAIL_LABEL}>Pairing code</p>
          <code className={DETAIL_CODE}>{offer.pairing.code}</code>
        </div>
        {offer.command ? (
          <div className="space-y-1">
            <p className={DETAIL_LABEL}>Install command</p>
            <pre className="overflow-x-auto rounded-md bg-muted p-2 text-[11px] text-foreground">
              {offer.command}
            </pre>
          </div>
        ) : null}
      </div>
    </details>
  )
}

function installTargetPhrase(target: HarnessTargetChoice | undefined): string {
  if (!target) return ''
  if (target.kind === 'ssh-device' || target.kind === 'ssh-link' || target.kind === 'ssh-manual') {
    return 'via SSH'
  }
  if (target.kind === 'container') return 'in Docker'
  if (target.kind === 'local-host') return 'on the hub machine'
  return ''
}

function JobLog({ job, onCancel }: { job: AdapterInstallJob; onCancel: () => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <StatusBadge
          tone={job.state === 'succeeded' ? 'success' : job.state === 'failed' ? 'danger' : 'info'}
        >
          {job.state}
        </StatusBadge>
        {job.state === 'running' ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
      <pre className="max-h-40 overflow-auto rounded-md bg-neutral-950 p-2 text-[11px] whitespace-pre-wrap text-neutral-100">
        {job.lines.join('\n')}
      </pre>
      {job.error ? <Notice tone="danger">{job.error}</Notice> : null}
    </div>
  )
}

export function HarnessPairFooter({ flow }: { flow: HarnessPairingFlow }) {
  if (flow.step === 1) {
    return (
      <footer className="panel-setup-foot">
        <div className="flex w-full justify-end">
          <Button
            type="button"
            onClick={() => void flow.begin()}
            disabled={!flow.canContinue || flow.pending !== undefined}
          >
            {flow.pending === 'create' ? (
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {flow.pending === 'create'
              ? 'Preparing…'
              : flow.autoInstall
                ? 'Pair Now'
                : 'Generate Code'}
          </Button>
        </div>
      </footer>
    )
  }

  if (flow.pairing && (flow.connection || flow.expired)) {
    return (
      <footer className="panel-setup-foot">
        <div className="flex w-full items-center justify-end gap-2">
          {flow.expired ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void flow.startOver()}
              disabled={flow.pending !== undefined}
            >
              Create new code
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => void flow.close()}
            disabled={flow.pending !== undefined}
          >
            {flow.pending === 'close' ? (
              <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {flow.expired ? 'Close' : 'Done'}
          </Button>
        </div>
      </footer>
    )
  }

  if (flow.offer) {
    return (
      <footer className="panel-setup-foot">
        <div className="grid w-full grid-cols-2 gap-2">
          <CopyButton
            value={flow.offer.pairing.code}
            label="Copy code"
            variant="block"
            onError={flow.reportError}
          />
          <CopyButton
            value={flow.offer.command ?? flow.offer.pairing.code}
            label={flow.offer.command ? 'Copy command' : 'Copy code'}
            variant="block"
            onError={flow.reportError}
          />
        </div>
      </footer>
    )
  }

  return <footer className="panel-setup-foot" />
}
