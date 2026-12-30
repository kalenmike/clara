import { ATTENTION_LABELS, type AttentionKind } from '@clara/shared-types'

const DETAIL_MAX = 180

export type AttentionPushNotificationPayload = {
  v: 1
  kind: AttentionKind
  threadID: string
  title: string
  body: string
  url: string
  tag: string
}

/** A hub schedule can notify without belonging to any thread. */
export type LimitResetPushNotificationPayload = {
  v: 1
  kind: 'limit-reset'
  title: string
  body: string
  url: string
  tag: string
}

export type PushNotificationPayload =
  AttentionPushNotificationPayload | LimitResetPushNotificationPayload

export function buildPushPayload(input: {
  kind: AttentionKind
  threadID: string
  threadTitle?: string
  detail?: string
  url: string
}): PushNotificationPayload {
  const name = input.threadTitle?.trim() || 'Untitled thread'
  const suffix = input.detail?.trim() ? `: ${clip(input.detail)}` : '.'

  return {
    v: 1,
    kind: input.kind,
    threadID: input.threadID,
    title: ATTENTION_LABELS[input.kind],
    body: attentionBody(input.kind, name, suffix),
    url: input.url,
    tag: `clara:${input.threadID}`,
  }
}

export function buildLimitResetPayload(input: {
  reminderID: string
  windowLabel: string
  plan: string
  adapterLabel: string
}): LimitResetPushNotificationPayload {
  const label = clip(input.windowLabel) || 'Usage limit'
  const plan = clip(input.plan) || 'your plan'
  const adapter = clip(input.adapterLabel) || 'your adapter'
  return {
    v: 1,
    kind: 'limit-reset',
    title: `${label} available again`,
    body: `${label} on ${plan} for ${adapter} is available to use again.`,
    url: '/',
    tag: `clara:usage-reminder:${input.reminderID}`,
  }
}

function attentionBody(kind: AttentionKind, name: string, suffix: string): string {
  switch (kind) {
    case 'review':
      return `Agent finished “${name}” — ready for review.`
    case 'question':
      return `Agent is waiting on you in “${name}”${suffix}`
    case 'plan':
      return `Plan is ready in “${name}” — start work or adjust it.`
    case 'error':
      return `Run failed in “${name}”${suffix}`
  }
}

function clip(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > DETAIL_MAX ? `${clean.slice(0, DETAIL_MAX - 1)}…` : clean
}
