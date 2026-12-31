import { useCallback, useEffect, useState } from 'react'

import type { ClaraThemeCatalog, ClaraThemeCatalogEntry } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Text } from '@clara/ui/components/typography'
import { useClaraConnection } from '@clara/sdk-react'
import {
  groupThemeCatalog,
  importThemeFromCatalog,
  loadThemeCatalog,
  loadThemeDocument,
  themeGalleryEntryKey,
  themeProviders,
  themeRegistryIds,
} from '@/features/theme/theme-gallery'
import { ThemeGalleryCard, type ThemePreviewState } from './theme-gallery-card'
import { SpinnerIcon, ArrowsClockwiseIcon, StorefrontIcon } from '@phosphor-icons/react'

const ALL = 'all'

type PreviewState = ThemePreviewState

export function ThemeGalleryDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { client } = useClaraConnection()
  const [catalog, setCatalog] = useState<ClaraThemeCatalog>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [registryFilter, setRegistryFilter] = useState(ALL)
  const [providerFilter, setProviderFilter] = useState(ALL)
  const [previews, setPreviews] = useState<Record<string, PreviewState>>({})
  const [importing, setImporting] = useState<string>()
  const [importError, setImportError] = useState<string>()

  const load = useCallback(async () => {
    if (!client) {
      setError('Connect to your hub to browse registry themes.')
      setCatalog(undefined)
      return
    }
    setLoading(true)
    setError(undefined)
    setImportError(undefined)
    try {
      setCatalog(await loadThemeCatalog(client))
    } catch (cause) {
      setCatalog(undefined)
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [client])

  useEffect(() => {
    if (!open) return
    setRegistryFilter(ALL)
    setProviderFilter(ALL)
    setPreviews({})
    void load()
  }, [load, open])

  useEffect(() => {
    if (!open || !client || !catalog) return
    let active = true
    for (const entry of catalog.themes) {
      const key = themeGalleryEntryKey(entry)
      setPreviews((current) => ({ ...current, [key]: { state: 'loading' } }))
      void loadThemeDocument(client, entry)
        .then((result) => {
          if (!active) return
          setPreviews((current) => ({
            ...current,
            [key]: result.ok
              ? { state: 'ready', theme: result.value }
              : { state: 'error', errors: result.errors },
          }))
        })
        .catch((cause: unknown) => {
          if (!active) return
          setPreviews((current) => ({
            ...current,
            [key]: {
              state: 'error',
              errors: [],
              message: cause instanceof Error ? cause.message : String(cause),
            },
          }))
        })
    }
    return () => {
      active = false
    }
  }, [catalog, client, open])

  const themes = catalog?.themes ?? []
  const groups = groupThemeCatalog(themes, {
    ...(registryFilter === ALL ? {} : { registryId: registryFilter }),
    ...(providerFilter === ALL ? {} : { provider: providerFilter }),
    includeShadowed: true,
  })

  const importTheme = async (entry: ClaraThemeCatalogEntry) => {
    if (!client) return
    const key = themeGalleryEntryKey(entry)
    setImporting(key)
    setImportError(undefined)
    try {
      const result = await importThemeFromCatalog(client, entry)
      if (!result.ok) {
        const detail =
          result.message ?? result.errors.map((item) => `${item.path} ${item.message}`).join('; ')
        setImportError(detail || 'The theme could not be imported.')
        return
      }
      onOpenChange(false)
    } finally {
      setImporting(undefined)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <StorefrontIcon className="size-4" /> Browse themes
          </DialogTitle>
          <DialogDescription>
            Themes come from the registry sources your hub has verified. Clara fetches the file
            through the hub and saves it in this device's config folder; CSS and unknown tokens are
            rejected.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <div className="space-y-2 rounded-popover border border-destructive/30 bg-destructive/5 p-3">
            <Text variant="caption" tone="destructive">
              {error}
            </Text>
            {client ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                <ArrowsClockwiseIcon className="size-3.5" />
                Try again
              </Button>
            ) : null}
          </div>
        ) : null}

        {importError ? (
          <Text
            variant="caption"
            tone="destructive"
            className="rounded-popover border border-destructive/30 bg-destructive/5 p-2"
          >
            {importError}
          </Text>
        ) : null}

        {!error ? (
          <div className="flex flex-wrap items-end gap-2">
            <Label variant="caption" className="grid gap-1 font-medium">
              Source
              <Select value={registryFilter} onValueChange={setRegistryFilter}>
                <SelectTrigger className="w-44" aria-label="Filter by registry source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All sources</SelectItem>
                  {themeRegistryIds(themes).map((id) => (
                    <SelectItem key={id} value={id}>
                      {id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Label>
            <Label variant="caption" className="grid gap-1 font-medium">
              Provider
              <Select value={providerFilter} onValueChange={setProviderFilter}>
                <SelectTrigger className="w-44" aria-label="Filter by provider">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All providers</SelectItem>
                  {themeProviders(themes).map((provider) => (
                    <SelectItem key={provider} value={provider}>
                      {provider}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Label>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              <ArrowsClockwiseIcon className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        ) : null}

        {loading && !catalog ? (
          <Text as="div" variant="caption" tone="muted" className="flex items-center gap-2 py-6">
            <SpinnerIcon className="size-4 animate-spin" />
            Reading verified registry themes.
          </Text>
        ) : null}

        {!loading && catalog && themes.length === 0 ? (
          <Text
            as="div"
            variant="caption"
            tone="muted"
            className="rounded-popover border border-dashed border-border p-6 text-center"
          >
            No verified theme is available. Add a registry source in the hub panel, or import a
            theme file instead.
          </Text>
        ) : null}

        {themes.length > 0 && groups.length === 0 ? (
          <Text
            as="div"
            variant="caption"
            tone="muted"
            className="rounded-popover border border-dashed border-border p-6 text-center"
          >
            No theme matches these filters.
          </Text>
        ) : null}

        <div className="space-y-4">
          {groups.map((group) => (
            <section key={`${group.registryId}:${group.provider}`} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Text as="span" variant="caption" weight="medium">
                  {group.registryId}
                </Text>
                <Text
                  as="span"
                  variant="micro"
                  tone="muted"
                  className="rounded-trace border border-border px-1.5 py-0.5"
                >
                  {group.provider}
                </Text>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {group.entries.map((entry) => (
                  <ThemeGalleryCard
                    key={themeGalleryEntryKey(entry)}
                    entry={entry}
                    preview={previews[themeGalleryEntryKey(entry)]}
                    importing={importing === themeGalleryEntryKey(entry)}
                    onImport={() => void importTheme(entry)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
