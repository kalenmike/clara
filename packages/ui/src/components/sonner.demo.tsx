import type { CSSProperties } from 'react'
import {
  CheckCircleIcon,
  InfoIcon,
  SpinnerIcon,
  WarningIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { Button } from './button'
import { toast } from './sonner'

type StaticToastType = 'default' | 'success' | 'error' | 'warning' | 'info' | 'loading'

const toastIcons = {
  success: CheckCircleIcon,
  error: XCircleIcon,
  warning: WarningIcon,
  info: InfoIcon,
  loading: SpinnerIcon,
} as const

const toastViewportStyle = {
  '--normal-bg': 'var(--popover)',
  '--normal-text': 'var(--popover-foreground)',
  '--normal-border': 'var(--border)',
  '--border-radius': 'var(--r-popover)',
  '--width': '100%',
  fontFamily: 'var(--font-sans)',
  '--toast-icon-margin-start': '-0.1875rem',
  '--toast-icon-margin-end': '0.25rem',
  '--toast-svg-margin-start': '-0.0625rem',
  '--toast-svg-margin-end': '0',
} as CSSProperties

function StaticToast({
  type = 'default',
  title,
  description,
}: {
  type?: StaticToastType
  title: string
  description?: string
}) {
  const Icon = type === 'default' ? null : toastIcons[type]

  return (
    <div
      data-sonner-toast=""
      data-styled="true"
      data-type={type}
      data-mounted="true"
      data-clara-progress={type === 'loading' ? undefined : 'none'}
      className="cn-toast"
      style={{
        position: 'relative',
        opacity: 1,
        transform: 'none',
        ...(type === 'loading' ? {} : { backgroundSize: '100% 2px' }),
      }}
    >
      {Icon ? (
        <div data-icon="">
          <Icon className={type === 'loading' ? 'size-4 animate-spin' : 'size-4'} />
        </div>
      ) : null}
      <div data-content="">
        <div data-title="">{title}</div>
        {description ? <div data-description="">{description}</div> : null}
      </div>
    </div>
  )
}

function StaticToastPreview(props: {
  type?: StaticToastType
  title: string
  description?: string
}) {
  return (
    <div className="mx-auto flex w-full max-w-[22.25rem] flex-col gap-2" style={toastViewportStyle}>
      <StaticToast {...props} />
    </div>
  )
}

function DefaultToastState() {
  return (
    <StaticToastPreview
      title="Thread archived"
      description="Restore it from the archive at any time."
    />
  )
}

function SuccessToastState() {
  return <StaticToastPreview type="success" title="Changes saved" />
}

function ErrorToastState() {
  return <StaticToastPreview type="error" title="Connection failed" />
}

function WarningToastState() {
  return <StaticToastPreview type="warning" title="Storage almost full" />
}

function InfoToastState() {
  return <StaticToastPreview type="info" title="Update available" />
}

function LoadingToastState() {
  return <StaticToastPreview type="loading" title="Saving changes…" />
}

function SonnerDemo() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        onClick={() =>
          toast('Thread archived', { description: 'Restore it from the archive at any time.' })
        }
      >
        Default toast
      </Button>
      <Button variant="outline" onClick={() => toast.success('Changes saved')}>
        Success toast
      </Button>
      <Button variant="outline" onClick={() => toast.error('Connection failed')}>
        Error toast
      </Button>
      <Button variant="outline" onClick={() => toast('Backup finished', { duration: 8000 })}>
        Long toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.promise(new Promise((resolve) => setTimeout(resolve, 2000)), {
            loading: 'Saving changes…',
            success: 'Changes saved',
            error: 'Could not save changes',
          })
        }
      >
        Promise toast
      </Button>
    </div>
  )
}

export default Object.assign(SonnerDemo, {
  states: [
    { label: 'Default', render: DefaultToastState },
    { label: 'Success', render: SuccessToastState },
    { label: 'Error', render: ErrorToastState },
    { label: 'Warning', render: WarningToastState },
    { label: 'Info', render: InfoToastState },
    { label: 'Loading', render: LoadingToastState },
  ],
})
