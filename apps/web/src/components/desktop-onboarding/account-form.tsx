import { useState, type FormEvent, type ReactNode } from 'react'
import type { HubClaimInput } from '@clara/sdk-onboarding'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import { FieldSet } from '@clara/ui/components/field-set'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import { SetupCard } from './setup-card'

const MIN_PASSWORD_LENGTH = 12

export function AccountForm({
  reset,
  tokenRequired,
  busy,
  error,
  onSubmit,
}: {
  /** The account exists and its password was reset on this computer. */
  reset: boolean
  tokenRequired: boolean
  busy: boolean
  error: string | null
  onSubmit: (input: HubClaimInput) => void
}) {
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [token, setToken] = useState('')
  const [startAtLogin, setStartAtLogin] = useState(true)
  const [mismatch, setMismatch] = useState(false)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setMismatch(password !== confirm)
    if (password !== confirm) return
    onSubmit({ username, password, startAtLogin, ...(token ? { token } : {}) })
  }

  return (
    <SetupCard
      title={reset ? 'Choose a new password' : 'Create your hub account'}
      description={
        reset
          ? 'The password for the hub on this computer was reset.'
          : 'This account manages the hub on this computer. You stay signed in here.'
      }
      error={mismatch ? 'The passwords do not match.' : error}
    >
      <form className="space-y-3" onSubmit={submit}>
        <FieldSet disabled={busy} className="space-y-3">
          {!reset && (
            <Field id="hub-username" label="Username">
              <Input
                id="hub-username"
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                maxLength={64}
                required
              />
            </Field>
          )}
          <Field id="hub-password" label={reset ? 'New password' : 'Password'}>
            <Input
              id="hub-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={MIN_PASSWORD_LENGTH}
              aria-describedby="hub-password-hint"
              required
            />
            <Text as="p" id="hub-password-hint" variant="caption" tone="muted">
              At least {MIN_PASSWORD_LENGTH} characters.
            </Text>
          </Field>
          <Field id="hub-confirm" label="Confirm password">
            <Input
              id="hub-confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              required
            />
          </Field>
          {tokenRequired && (
            <Field id="hub-token" label="Setup token">
              <Input
                id="hub-token"
                type="password"
                autoComplete="one-time-code"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                required
              />
              <Text as="p" variant="caption" tone="muted">
                Whoever started this hub set a token. Ask them for it.
              </Text>
            </Field>
          )}
          {!reset && (
            <Label variant="caption">
              <Checkbox
                checked={startAtLogin}
                onCheckedChange={(value) => setStartAtLogin(value === true)}
              />
              Start the hub when I sign in to this computer
            </Label>
          )}
        </FieldSet>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Setting up…' : reset ? 'Save password' : 'Create account'}
        </Button>
        {busy && (
          <Text as="p" role="status" variant="caption" tone="muted" className="text-center">
            The first start can take a minute.
          </Text>
        )}
      </form>
    </SetupCard>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} variant="caption">
        {label}
      </Label>
      {children}
    </div>
  )
}
