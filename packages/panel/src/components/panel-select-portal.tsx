import { createContext, useContext, type ComponentProps, type ReactNode } from 'react'
import { SelectContent } from '@clara/ui/components/select'

/**
 * The element a select menu should mount into. A native `<dialog>` opened with
 * `showModal()` (such as the shared `NativeDialog`) lives in the browser's top
 * layer, so a menu portaled to `document.body` is painted behind it regardless
 * of its z-index. Mounting the menu inside the dialog keeps it above the dialog
 * content.
 */
const PanelSelectPortalContext = createContext<HTMLElement | null>(null)

export function PanelSelectPortalProvider({
  container,
  children,
}: {
  container: HTMLElement | null
  children: ReactNode
}) {
  return (
    <PanelSelectPortalContext.Provider value={container}>
      {children}
    </PanelSelectPortalContext.Provider>
  )
}

/** A select menu that stays above the native dialog it opens from. */
export function PanelSelectContent({
  position = 'popper',
  align = 'start',
  ...props
}: Omit<ComponentProps<typeof SelectContent>, 'container'>) {
  const container = useContext(PanelSelectPortalContext)
  return (
    <SelectContent
      {...props}
      position={position}
      align={align}
      container={container ?? undefined}
    />
  )
}
