import { useClara } from '@clara/sdk-react'
import type { SetupHarness } from '@clara/sdk-onboarding'
import { useHarnessSetup } from '@clara/sdk-onboarding/react'
import { Button } from '@clara/ui/components/button'
import { Disclosure, DisclosureSummary } from '@clara/ui/components/disclosure'
import { CodeBlock, List, ListItem, Text, TextLink } from '@clara/ui/components/typography'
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
      <Text
        as="p"
        role="status"
        tone="muted"
        className="flex items-center justify-center gap-2 py-10"
      >
        <SpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
        Looking for coding agents…
      </Text>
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
          <List plain className="space-y-2">
            {found.map((harness) => (
              <HarnessRow
                key={harness.kind}
                harness={harness}
                checking={loading}
                onConnect={() => void setup.connect(harness.kind)}
                onCheck={() => void setup.detect()}
              />
            ))}
          </List>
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
                size="sm"
                className="w-full text-muted-foreground"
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
    <ListItem className="space-y-2 rounded-popover border p-3">
      <div className="flex items-center gap-3">
        <HarnessIcon kind={harness.kind} className="size-5" />
        <div className="min-w-0 flex-1">
          <Text as="p" weight="medium">
            {label}
          </Text>
          {version && (
            <Text as="p" variant="caption" tone="muted">
              Version {version}
            </Text>
          )}
        </div>
        {state === 'connected' ? (
          <Text
            as="span"
            role="status"
            variant="caption"
            tone="muted"
            className="flex items-center gap-1"
          >
            <CheckIcon className="size-4 text-primary" aria-hidden="true" />
            Connected
          </Text>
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
        <Text
          as="div"
          role="status"
          variant="caption"
          className="flex items-center gap-3 rounded-popover bg-muted/50 p-2"
        >
          <Text as="p" variant="inherit" className="min-w-0 flex-1">
            {notice}
          </Text>
          <Button size="sm" variant="outline" disabled={checking} onClick={onCheck}>
            {checking ? 'Checking…' : 'Check again'}
          </Button>
        </Text>
      )}
      {error && (
        <Text as="p" role="alert" variant="caption" tone="destructive">
          {error}
        </Text>
      )}
      {log && (
        <Disclosure className="text-muted-foreground">
          <DisclosureSummary className="cursor-pointer">
            <Text as="span" variant="caption">
              Show details
            </Text>
          </DisclosureSummary>
          <CodeBlock
            className="mt-1 max-h-40 overflow-auto rounded-popover border-0 bg-muted/50"
            preClassName="p-2 leading-normal whitespace-pre-wrap"
          >
            {log.join('\n')}
          </CodeBlock>
        </Disclosure>
      )}
    </ListItem>
  )
}

function MissingHarnesses({ harnesses, also }: { harnesses: SetupHarness[]; also: boolean }) {
  return (
    <Text as="p" variant="caption" tone="muted">
      {also ? 'Clara also works with ' : 'Get '}
      {harnesses.map((harness, index) => (
        <span key={harness.kind}>
          {index > 0 && (index === harnesses.length - 1 ? (also ? ' and ' : ' or ') : ', ')}
          <TextLink
            href={harness.installUrl}
            target="_blank"
            rel="noreferrer"
            variant="inline"
            className="text-foreground underline-offset-2"
          >
            {harness.label}
          </TextLink>
        </span>
      ))}
      .
    </Text>
  )
}
