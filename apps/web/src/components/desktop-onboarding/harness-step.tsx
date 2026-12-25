import { useClara } from '@clara/sdk-react'
import type { SetupHarness } from '@clara/sdk-onboarding'
import { useHarnessSetup } from '@clara/sdk-onboarding/react'
import { Button } from '@clara/ui/components/button'
import { CheckIcon, SpinnerIcon } from '@phosphor-icons/react'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { SetupCard } from './setup-card'

/** Connect a harness found on this computer. Every choice here is optional. */
export function HarnessStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const clara = useClara()
  const { setup, loading, error, harnesses } = useHarnessSetup({ client: () => clara.client })
  const found = harnesses.filter((item) => item.installed || item.state !== 'idle')
  const missing = harnesses.filter((item) => !found.includes(item))
  const connected = harnesses.some((item) => item.state === 'connected')

  if (loading && found.length === 0) {
    return (
      <p
        role="status"
        className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"
      >
        <SpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
        Looking for coding agents…
      </p>
    )
  }

  return (
    <div data-clara-desktop-onboarding="harness">
      <SetupCard
        title={found.length > 0 ? 'Connect a coding agent' : 'Install a coding agent'}
        description={
          found.length > 0
            ? 'Clara found these on this computer. Connect the ones you want to use.'
            : 'Clara works with a coding agent on this computer, and none was found. Install one, sign in to it, then check again.'
        }
        error={error}
      >
        {found.length > 0 && (
          <ul className="space-y-2">
            {found.map((harness) => (
              <HarnessRow
                key={harness.kind}
                harness={harness}
                checking={loading}
                onConnect={() => void setup.connect(harness.kind)}
                onCheck={() => void setup.detect()}
              />
            ))}
          </ul>
        )}
        {missing.length > 0 && <MissingHarnesses harnesses={missing} also={found.length > 0} />}
        <div className="space-y-2">
          {connected ? (
            <Button className="w-full" onClick={onNext}>
              Continue
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                className="w-full"
                disabled={loading || harnesses.some((item) => item.state === 'connecting')}
                onClick={() => void setup.detect()}
              >
                {loading ? 'Checking…' : 'Check again'}
              </Button>
              <Button
                variant="link"
                className="w-full text-xs text-muted-foreground"
                onClick={onSkip}
              >
                Skip for now
              </Button>
            </>
          )}
        </div>
      </SetupCard>
    </div>
  )
}

function HarnessRow({
  harness,
  checking,
  onConnect,
  onCheck,
}: {
  harness: SetupHarness
  checking: boolean
  onConnect: () => void
  onCheck: () => void
}) {
  const { label, version, state, notice, error, log } = harness
  return (
    <li className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center gap-3">
        <HarnessIcon kind={harness.kind} className="size-5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{label}</p>
          {version && <p className="text-[11px] text-muted-foreground">Version {version}</p>}
        </div>
        {state === 'connected' ? (
          <span role="status" className="flex items-center gap-1 text-xs text-muted-foreground">
            <CheckIcon className="size-4 text-primary" aria-hidden="true" />
            Connected
          </span>
        ) : (
          <Button size="sm" disabled={state === 'connecting'} onClick={onConnect}>
            {state === 'connecting' && (
              <SpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
            )}
            {state === 'connecting' ? 'Connecting…' : state === 'failed' ? 'Try again' : 'Connect'}
          </Button>
        )}
      </div>
      {notice && (
        <div role="status" className="flex items-center gap-3 rounded-md bg-muted/50 p-2 text-xs">
          <p className="min-w-0 flex-1">{notice}</p>
          <Button size="sm" variant="outline" disabled={checking} onClick={onCheck}>
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {log && (
        <details className="text-[11px] text-muted-foreground">
          <summary className="cursor-pointer">Show details</summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted/50 p-2 whitespace-pre-wrap">
            {log.join('\n')}
          </pre>
        </details>
      )}
    </li>
  )
}

function MissingHarnesses({ harnesses, also }: { harnesses: SetupHarness[]; also: boolean }) {
  return (
    <p className="text-xs text-muted-foreground">
      {also ? 'Clara also works with ' : 'Get '}
      {harnesses.map((harness, index) => (
        <span key={harness.kind}>
          {index > 0 && (index === harnesses.length - 1 ? (also ? ' and ' : ' or ') : ', ')}
          <a
            href={harness.installUrl}
            target="_blank"
            rel="noreferrer"
            className="text-foreground underline underline-offset-2"
          >
            {harness.label}
          </a>
        </span>
      ))}
      .
    </p>
  )
}
