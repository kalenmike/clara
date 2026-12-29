import { useEffect, useState, type ReactNode } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { OnboardingOptions } from '@clara/sdk-onboarding'
import { useOnboarding } from '@clara/sdk-onboarding/react'
import { useClara } from '@clara/sdk-react'
import { Alert, AlertDescription, AlertTitle } from '@clara/ui/components/alert'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { SpinnerIcon } from '@phosphor-icons/react'
import { createDesktopHost } from '@/lib/desktop-onboarding'
import { AccountForm } from './account-form'
import { HarnessStep } from './harness-step'
import { InstallHubDialog } from './install-hub-dialog'
import { ProjectStep } from './project-step'
import { SetupCard } from './setup-card'

/**
 * First-run setup in the desktop app: find the hub on this computer, create its
 * account, and connect without a code. `children` is the pairing-code form,
 * shown whenever there is nothing to set up here.
 */
export function DesktopOnboarding({
  fresh,
  onHold,
  children,
}: {
  fresh: boolean
  /** True while setup still needs this page after the client has connected. */
  onHold: (hold: boolean) => void
  children: ReactNode
}) {
  // Decided once: connecting changes `fresh`, but must not end setup midway.
  const [firstRun] = useState(fresh)
  return firstRun ? <FirstRun onHold={onHold}>{children}</FirstRun> : children
}

function FirstRun({ onHold, children }: { onHold: (hold: boolean) => void; children: ReactNode }) {
  const clara = useClara()
  const setup = useOnboarding({
    host: createDesktopHost(),
    connect: async (code) => {
      if (!(await clara.connect(code))) {
        throw new Error(clara.snapshot.error ?? 'Clara could not connect to the hub.')
      }
    },
    onLogin: rememberLogin,
    onWarning: (message) =>
      toast.warning('Your hub is ready, with one problem', { description: message }),
  })
  const { onboarding, step, busy, error } = setup
  const [harnessReady, setHarnessReady] = useState(false)

  useEffect(() => {
    if (step === 'code') onHold(false)
  }, [step, onHold])

  if (step === 'done') {
    const skip = () => onHold(false)
    if (harnessReady) return <ProjectStep onSkip={skip} />
    return <HarnessStep onNext={() => setHarnessReady(true)} onSkip={skip} />
  }

  if (step === 'install') {
    return (
      <>
        {children}
        <InstallHubDialog
          busy={busy}
          error={error}
          onCheck={() => void onboarding.check()}
          onUseCode={onboarding.useCode}
        />
      </>
    )
  }

  if (step === 'code') {
    return (
      <>
        {error && (
          <Alert>
            <AlertTitle>Connect with a code</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {children}
      </>
    )
  }

  return (
    <div className="space-y-4" data-clara-desktop-onboarding={step}>
      {step === 'checking' ? (
        <Text
          as="p"
          role="status"
          tone="muted"
          className="flex items-center justify-center gap-2 py-10"
        >
          <SpinnerIcon className="size-4 animate-spin" aria-hidden="true" />
          Getting Clara ready…
        </Text>
      ) : step === 'account' || step === 'reset' ? (
        <AccountForm
          reset={step === 'reset'}
          tokenRequired={setup.tokenRequired}
          busy={busy}
          error={error}
          onSubmit={(input) => {
            // A reset hub was set up before, so it goes straight to the app.
            onHold(step === 'account')
            void onboarding.claim(input)
          }}
        />
      ) : step === 'start' ? (
        <SetupCard
          title="Your hub is not running"
          description="Clara is set up on this computer, but its hub is stopped."
          error={error}
        >
          <Button className="w-full" disabled={busy} onClick={() => void onboarding.start()}>
            {busy ? 'Starting…' : 'Start hub'}
          </Button>
        </SetupCard>
      ) : step === 'update' ? (
        <SetupCard
          title="Update your hub"
          description="The hub on this computer is too old for this app to set up. Run this in a terminal, then check again."
          command="clara upgrade"
          error={error}
        >
          <Button className="w-full" disabled={busy} onClick={() => void onboarding.check()}>
            {busy ? 'Checking…' : 'Check again'}
          </Button>
        </SetupCard>
      ) : (
        <SetupCard
          title="Your account is ready"
          description="The hub is set up, but this app could not connect to it."
          error={error}
        >
          <Button className="w-full" disabled={busy} onClick={() => void onboarding.retry()}>
            Try again
          </Button>
        </SetupCard>
      )}
      <Button
        variant="link"
        size="sm"
        className="w-full text-muted-foreground"
        disabled={busy && step !== 'checking'}
        onClick={onboarding.useCode}
      >
        My hub is on another computer
      </Button>
    </div>
  )
}

/** The hub panel in this window reuses this login; the panel stays lazy. */
const rememberLogin: OnboardingOptions['onLogin'] = ({ token, remember, username }) => {
  void import('@clara/panel').then((panel) => {
    panel.rememberLoginToken({ token, remember })
    panel.rememberPanelUsername(username)
    panel.rememberLocalSetupPath(window.localStorage)
  })
}
