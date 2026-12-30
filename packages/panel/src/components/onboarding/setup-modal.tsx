import { useEffect, useState } from 'react'
import { CheckIcon, CaretLeftIcon, CaretRightIcon, XIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { NativeDialog } from '@clara/ui/components/native-dialog'
import { Heading, Text } from '@clara/ui/components/typography'
import type { PanelSnapshot } from '@clara/shared-types'
import type { SetupPath, SetupState } from '../../lib/onboarding.ts'
import type { SetupModalMode } from '../../lib/use-onboarding.ts'
import { PanelSelectPortalProvider } from '../panel-select-portal.tsx'
import { ClientStep } from './client-step.tsx'
import { ConnectionStep } from './connection-step.tsx'
import { GuideStep } from './guide-step.tsx'
import { HarnessStep } from './harness-step.tsx'

type ModalStep = 'connection' | 'harness' | 'client' | 'ready' | 'guide'

const STEP_LABELS: Array<{ id: Exclude<ModalStep, 'guide'>; label: string }> = [
  { id: 'connection', label: 'Connection path' },
  { id: 'harness', label: 'Harness' },
  { id: 'client', label: 'Client' },
  { id: 'ready', label: 'Ready' },
]

export function SetupModal({
  open,
  mode,
  snapshot,
  setup,
  now,
  onChanged,
  onPathChange,
  onClose,
  onFinish,
}: {
  open: boolean
  mode: SetupModalMode
  snapshot: PanelSnapshot
  setup: SetupState
  now: number
  onChanged: () => void
  onPathChange: (path: SetupPath) => void
  onClose: () => void
  onFinish: () => void
}) {
  const [dialogElement, setDialogElement] = useState<HTMLDialogElement | null>(null)
  const [step, setStep] = useState<ModalStep>(() => initialStep(mode, setup))

  useEffect(() => {
    if (!open) return
    setStep(initialStep(mode, setup))
    // Only reset when the modal is opened or its mode changes; the snapshot
    // refreshes every five seconds and must not move the user between steps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode])

  const isGuide = step === 'guide'
  const stepIndex = STEP_LABELS.findIndex((item) => item.id === step)
  const canContinue =
    step === 'connection'
      ? setup.connectionReady
      : step === 'harness'
        ? setup.harnessReady
        : step === 'client'
          ? setup.clientReady
          : true
  const title = isGuide
    ? 'How Clara works'
    : mode === 'reconfigure'
      ? 'Reconfigure Clara'
      : 'Finish setting up Clara'
  const description = isGuide
    ? 'What the hub, adapters, relay, and paired clients do.'
    : mode === 'reconfigure'
      ? 'Change the connection path or update the harness and client pairing.'
      : 'Choose how devices connect, pair your harness, then pair a client.'

  const next = () => {
    if (step === 'connection') setStep('harness')
    else if (step === 'harness') setStep('client')
    else if (step === 'client') setStep('ready')
    else onFinish()
  }

  const back = () => {
    if (step === 'harness') setStep('connection')
    else if (step === 'client') setStep('harness')
    else if (step === 'ready') setStep('client')
  }

  return (
    <NativeDialog
      ref={setDialogElement}
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      className="panel-setup-dialog"
      aria-labelledby="panel-setup-title"
    >
      <PanelSelectPortalProvider container={dialogElement}>
        <div className="panel-setup-card">
          <header className="panel-setup-head">
            <div className="min-w-0">
              <Text as="div" variant="micro" tone="muted" weight="semibold" overline>
                Clara hub
              </Text>
              <Heading
                level={2}
                id="panel-setup-title"
                variant="reading"
                className="mt-0.5 leading-snug"
              >
                {title}
              </Heading>
              <Text variant="caption" tone="muted" className="mt-1">
                {description}
              </Text>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close setup"
              className="shrink-0"
            >
              <XIcon className="size-4" aria-hidden="true" />
            </Button>
          </header>

          {isGuide ? null : (
            <div className="panel-setup-progress">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <Text
                  as="span"
                  variant="caption"
                  weight="medium"
                  className="flex items-center gap-1.5"
                >
                  <CheckIcon className="size-3.5 text-emerald-500" aria-hidden="true" />
                  Owner account
                </Text>
                {STEP_LABELS.map((item, index) => {
                  const done =
                    item.id === 'connection'
                      ? setup.connectionReady
                      : item.id === 'harness'
                        ? setup.harnessReady
                        : item.id === 'client'
                          ? setup.clientReady
                          : setup.requiredDone
                  return (
                    <Text
                      as="span"
                      key={item.id}
                      variant="caption"
                      weight={item.id === step ? 'semibold' : 'normal'}
                      className={`flex items-center gap-1.5 ${
                        item.id === step ? 'text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      <Text
                        as="span"
                        variant="micro"
                        className={`grid size-4 place-items-center rounded-full border ${
                          done
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'border-border text-muted-foreground/70'
                        }`}
                        aria-hidden="true"
                      >
                        {done ? <CheckIcon className="size-2.5" /> : index + 1}
                      </Text>
                      {item.label}
                    </Text>
                  )
                })}
              </div>
              <Text as="span" variant="micro" tone="muted">
                {setup.progress.done} of {setup.progress.total} required steps
              </Text>
            </div>
          )}

          <div className="panel-setup-body">
            {step === 'connection' ? (
              <ConnectionStep
                snapshot={snapshot}
                setup={setup}
                now={now}
                onChanged={onChanged}
                onPathChange={onPathChange}
              />
            ) : step === 'harness' ? (
              <HarnessStep snapshot={snapshot} now={now} onChanged={onChanged} />
            ) : step === 'client' ? (
              <ClientStep snapshot={snapshot} setup={setup} now={now} onChanged={onChanged} />
            ) : (
              <GuideStep snapshot={snapshot} setup={setup} />
            )}
          </div>

          <footer className="panel-setup-foot">
            <div>
              {isGuide ? (
                <Button type="button" variant="outline" onClick={onFinish}>
                  Close
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={onClose}
                  className="h-auto p-0"
                >
                  Skip for now
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              {!isGuide && stepIndex > 0 ? (
                <Button type="button" variant="outline" onClick={back}>
                  <CaretLeftIcon className="size-3.5" aria-hidden="true" />
                  Back
                </Button>
              ) : null}
              {isGuide ? (
                <Button type="button" onClick={onFinish}>
                  Done
                </Button>
              ) : (
                <Button type="button" onClick={next} disabled={!canContinue}>
                  {step === 'ready' ? 'Done' : 'Continue'}
                  {step === 'ready' ? null : (
                    <CaretRightIcon className="size-3.5" aria-hidden="true" />
                  )}
                </Button>
              )}
            </div>
          </footer>
        </div>
      </PanelSelectPortalProvider>
    </NativeDialog>
  )
}

function initialStep(mode: SetupModalMode, setup: SetupState): ModalStep {
  if (mode === 'guide') return 'guide'
  if (mode === 'reconfigure') return 'connection'
  return setup.current
}
