import type { ComposerTarget } from '@/features/chat/composer-thread'
import type { PromptFile } from '@/features/chat/use-chat'

export type ComposerTab = ComposerTarget

/** Unsent text and attachments for one composer tab. */
export type ComposerDraft = {
  text: string
  files: PromptFile[]
}

/** Only text or attachments keep a tab alive when the route moves on. */
export function hasComposerInput(draft: ComposerDraft | undefined): boolean {
  return Boolean(draft && (draft.text.trim().length > 0 || draft.files.length > 0))
}

/** Add a selected slice after the draft's own text, on its own paragraph. */
export function appendDraftText(current: string, addition: string): string {
  const next = addition.trim()
  if (!next) return current
  if (current.trim().length === 0) return next
  return `${current.trimEnd()}\n\n${next}`
}

/** The text a composer mounts with when a handoff may already be waiting. */
export function initialComposerText(
  draft: string,
  handoff: { text?: string; append?: boolean }
): string {
  if (handoff.text === undefined) return draft
  return handoff.append ? appendDraftText(draft, handoff.text) : handoff.text
}

export function ensureComposerTab(
  tabs: readonly ComposerTab[],
  target: ComposerTarget
): ComposerTab[] {
  if (tabs.some((tab) => tab.threadID === target.threadID)) return tabs as ComposerTab[]
  return [...tabs, target]
}

export function removeComposerTab(tabs: readonly ComposerTab[], threadID: string): ComposerTab[] {
  return tabs.filter((tab) => tab.threadID !== threadID)
}

/**
 * Leaving a thread drops its tab unless that thread's composer has input.
 * The thread being entered always keeps a tab.
 */
export function leaveComposerTab(input: {
  tabs: readonly ComposerTab[]
  leaving: ComposerTarget
  hasInput: boolean
  next: ComposerTarget
}): ComposerTab[] {
  const tabs = input.hasInput ? input.tabs : removeComposerTab(input.tabs, input.leaving.threadID)
  return ensureComposerTab(tabs, input.next)
}

/** The thread on screen cannot lose its tab; every other tab can be closed. */
export function canCloseComposerTab(
  tab: ComposerTab,
  currentThreadID: string | undefined
): boolean {
  return tab.threadID !== currentThreadID
}

/**
 * Tabs are restored from local storage only when their draft still exists in
 * that browser. The current route always gets a tab even without a draft.
 */
export function pruneComposerTabs(
  tabs: readonly ComposerTab[],
  currentThreadID: string | undefined,
  hasStoredDraft: (threadID: string) => boolean
): ComposerTab[] {
  const kept: ComposerTab[] = []
  const seen = new Set<string>()
  for (const tab of tabs) {
    if (seen.has(tab.threadID)) continue
    if (tab.threadID !== currentThreadID && !hasStoredDraft(tab.threadID)) continue
    seen.add(tab.threadID)
    kept.push(tab)
  }
  return kept
}

function isComposerTab(value: unknown): value is ComposerTab {
  if (typeof value !== 'object' || value === null) return false
  const tab = value as Record<string, unknown>
  if (typeof tab.threadID !== 'string' || tab.threadID.trim().length === 0) return false
  if (tab.spaceID !== undefined && typeof tab.spaceID !== 'string') return false
  return true
}

export function parseComposerTabs(raw: string | null): ComposerTab[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    const tabs: ComposerTab[] = []
    const seen = new Set<string>()
    for (const entry of value) {
      if (!isComposerTab(entry) || seen.has(entry.threadID)) continue
      seen.add(entry.threadID)
      tabs.push({ threadID: entry.threadID, spaceID: entry.spaceID })
    }
    return tabs
  } catch {
    return []
  }
}

export function serializeComposerTabs(tabs: readonly ComposerTab[]): string {
  return JSON.stringify(tabs.map(({ threadID, spaceID }) => ({ threadID, spaceID })))
}
