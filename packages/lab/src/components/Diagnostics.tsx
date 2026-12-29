import type { Diagnostic } from '../types'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { StatusBadge } from '@clara/ui/patterns/status-badge'

export function Diagnostics({
  diagnostics,
  onOpenSource,
}: {
  diagnostics: Diagnostic[]
  onOpenSource?: (path: string) => void
}) {
  if (!diagnostics.length) {
    return (
      <Text as="div" size="inherit" className="diagnostics diagnostics-ok">
        No diagnostics. The package compiles cleanly.
      </Text>
    )
  }
  return (
    <div className="diagnostics">
      {diagnostics.map((diagnostic, index) => (
        <Text
          key={`${diagnostic.code}-${diagnostic.stepPath ?? diagnostic.path ?? index}`}
          as="div"
          size="inherit"
          className={`diagnostic diagnostic-${diagnostic.severity}`}
        >
          <StatusBadge
            tone={
              diagnostic.severity === 'error'
                ? 'danger'
                : diagnostic.severity === 'warning'
                  ? 'warning'
                  : 'neutral'
            }
          >
            {diagnostic.severity}
          </StatusBadge>
          <Text as="span" size="inherit" font="mono" className="diagnostic-code">
            {diagnostic.code}
          </Text>
          <span className="diagnostic-message">{diagnostic.message}</span>
          {diagnostic.path && onOpenSource ? (
            <Button
              type="button"
              variant="link"
              className="inline h-auto p-0 text-xs"
              onClick={() => onOpenSource(diagnostic.path as string)}
            >
              {diagnostic.path}
            </Button>
          ) : diagnostic.path ? (
            <span className="muted">{diagnostic.path}</span>
          ) : null}
        </Text>
      ))}
    </div>
  )
}
