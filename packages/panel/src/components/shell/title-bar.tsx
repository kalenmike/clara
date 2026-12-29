import { SignOutIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Strong, Text } from '@clara/ui/components/typography'

export function TitleBar({ onLogout }: { onLogout: () => void }) {
  return (
    <header className="panel-titlebar">
      <div className="panel-titlebar-brand">
        <Text
          as="span"
          variant="body"
          weight="semibold"
          className="panel-titlebar-mark"
          aria-hidden="true"
        >
          C
        </Text>
        <Strong>Clara hub panel</Strong>
        <Text as="span" variant="micro" overline className="panel-titlebar-tag">
          hub
        </Text>
      </div>

      <div className="panel-titlebar-actions">
        <Button type="button" variant="outline" onClick={onLogout}>
          <SignOutIcon className="size-3.5" aria-hidden="true" />
          <span className="panel-button-label">Sign out</span>
        </Button>
      </div>
    </header>
  )
}
