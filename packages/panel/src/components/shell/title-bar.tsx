import { LogOut } from 'lucide-react'
import { Button } from '@clara/ui/components/button'

export function TitleBar({ onLogout }: { onLogout: () => void }) {
  return (
    <header className="panel-titlebar">
      <div className="panel-titlebar-brand">
        <span className="panel-titlebar-mark" aria-hidden="true">
          C
        </span>
        <strong>Clara hub panel</strong>
        <span className="panel-titlebar-tag">hub</span>
      </div>

      <div className="panel-titlebar-actions">
        <Button type="button" variant="outline" onClick={onLogout}>
          <LogOut className="size-3.5" aria-hidden="true" />
          <span className="panel-button-label">Sign out</span>
        </Button>
      </div>
    </header>
  )
}
