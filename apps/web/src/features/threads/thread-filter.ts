import type {
  ClaraCaseSummary,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpaceDevice,
  ClaraThread,
} from '@clara/api-contract'
import { locationHostID } from '@/features/projects/project-devices'
import { projectLabel, threadLocation } from '@/features/projects/project-locations'
import type { ProjectFilter } from '@/lib/project-filter'

export type ThreadFilterMatch = 'all' | 'any'
export type ThreadFilterField = 'project' | 'harness' | 'device' | 'case'
export type ThreadFilterConditionOperator = 'in' | 'not-in' | 'has' | 'none'

export type ThreadFilterCondition = {
  type: 'condition'
  id: string
  field: ThreadFilterField
  operator: ThreadFilterConditionOperator
  values: string[]
}

export type ThreadFilterGroup = {
  type: 'group'
  id: string
  match: ThreadFilterMatch
  children: ThreadFilterNode[]
}

export type ThreadFilterNode = ThreadFilterCondition | ThreadFilterGroup
export type ThreadFilter = ThreadFilterGroup

export type ThreadFilterConditionInput = {
  id?: string
  field?: ThreadFilterField
  operator?: ThreadFilterConditionOperator
  values?: readonly string[]
}

export type ThreadFilterGroupInput = {
  id?: string
  match?: ThreadFilterMatch
  children?: readonly ThreadFilterNode[]
}

export type ThreadFilterOption = {
  value: string
  label: string
  description?: string
}

export type ThreadFilterOptions = {
  project: ThreadFilterOption[]
  harness: ThreadFilterOption[]
  device: ThreadFilterOption[]
  case: ThreadFilterOption[]
}

export type ThreadFilterContext = {
  projects: readonly ClaraProject[]
  locations: readonly ClaraProjectLocation[]
  devices: readonly ClaraSpaceDevice[]
  cases?: readonly ClaraCaseSummary[]
}

const THREAD_FILTER_FIELDS: readonly ThreadFilterField[] = ['project', 'harness', 'device', 'case']
const MEMBERSHIP_OPERATORS: readonly ThreadFilterConditionOperator[] = ['in', 'not-in']
const CASE_OPERATORS: readonly ThreadFilterConditionOperator[] = ['in', 'not-in', 'has', 'none']
const MAX_NODE_ID_LENGTH = 200

let idSequence = 0

function generateID(prefix: 'condition' | 'group', seen?: Set<string>): string {
  let id: string
  do {
    idSequence += 1
    const random = Math.random().toString(36).slice(2, 8)
    id = `${prefix}-${Date.now().toString(36)}-${idSequence.toString(36)}-${random}`
  } while (seen?.has(id))
  seen?.add(id)
  return id
}

function isThreadFilterField(value: unknown): value is ThreadFilterField {
  return typeof value === 'string' && (THREAD_FILTER_FIELDS as readonly string[]).includes(value)
}

function isOperatorForField(
  field: ThreadFilterField,
  value: unknown
): value is ThreadFilterConditionOperator {
  if (value === 'in' || value === 'not-in') return true
  return field === 'case' && (value === 'has' || value === 'none')
}

function parseOperator(
  field: ThreadFilterField,
  value: unknown
): ThreadFilterConditionOperator | null {
  return isOperatorForField(field, value) ? value : null
}

/** The operators a field accepts. `has` and `none` apply only to Cases. */
export function threadFilterOperatorsForField(
  field: ThreadFilterField
): readonly ThreadFilterConditionOperator[] {
  return field === 'case' ? CASE_OPERATORS : MEMBERSHIP_OPERATORS
}

function normalizeValues(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const next: string[] = []
  for (const item of values) {
    if (typeof item !== 'string' || item.trim().length === 0 || seen.has(item)) continue
    seen.add(item)
    next.push(item)
  }
  return next
}

function validNodeID(id: unknown): id is string {
  if (typeof id !== 'string') return false
  const trimmed = id.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_NODE_ID_LENGTH) return false
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index)
    if (code < 32 || code === 127) return false
  }
  return true
}

/** A fresh condition node with a blank value list unless values are supplied. */
export function createThreadFilterCondition(
  input: ThreadFilterField | ThreadFilterConditionInput = {}
): ThreadFilterCondition {
  const options = typeof input === 'string' ? { field: input } : input
  const field = isThreadFilterField(options.field) ? options.field : 'project'
  const operator = isOperatorForField(field, options.operator) ? options.operator : 'in'
  const values = operator === 'has' || operator === 'none' ? [] : normalizeValues(options.values)
  const id = validNodeID(options.id) ? options.id.trim() : generateID('condition')
  return { type: 'condition', id, field, operator, values }
}

/** A fresh group node. The default empty root uses `all`. */
export function createThreadFilterGroup(
  input: ThreadFilterMatch | ThreadFilterGroupInput = {}
): ThreadFilterGroup {
  const options = typeof input === 'string' ? { match: input } : input
  const match = options.match === 'any' ? 'any' : 'all'
  const id = validNodeID(options.id) ? options.id.trim() : generateID('group')
  return {
    type: 'group',
    id,
    match,
    children: options.children ? [...options.children] : [],
  }
}

export function emptyThreadFilter(): ThreadFilter {
  return { type: 'group', id: generateID('group'), match: 'all', children: [] }
}

function conditionIsComplete(condition: ThreadFilterCondition): boolean {
  if (!isThreadFilterField(condition.field)) return false
  if (!isOperatorForField(condition.field, condition.operator)) return false
  if (condition.operator === 'has' || condition.operator === 'none') return true
  return (
    Array.isArray(condition.values) &&
    condition.values.some((value) => typeof value === 'string' && value.trim().length > 0)
  )
}

function nodeIsValid(node: ThreadFilterNode): boolean {
  if (!node || typeof node !== 'object' || !validNodeID(node.id)) return false
  if (node.type === 'condition') return conditionIsComplete(node)
  if (node.type !== 'group') return false
  if (node.match !== 'all' && node.match !== 'any') return false
  if (!Array.isArray(node.children) || node.children.length === 0) return false
  return node.children.every(nodeIsValid)
}

function countChildren(children: readonly ThreadFilterNode[] | undefined): number {
  if (!Array.isArray(children)) return 0
  let count = 0
  for (const child of children) {
    if (!child || typeof child !== 'object') continue
    if (child.type === 'condition') count += 1
    else if (child.type === 'group') count += countChildren(child.children)
  }
  return count
}

/** Every condition in the expression, across nested groups. */
export function threadFilterConditionCount(filter: ThreadFilter | null | undefined): number {
  if (!filter) return 0
  return countChildren(filter.children)
}

/** A filter with no conditions keeps every thread, like an absent filter. */
export function threadFilterIsEmpty(filter: ThreadFilter | null | undefined): boolean {
  return threadFilterConditionCount(filter) === 0
}

export function threadFilterIsValid(filter: ThreadFilter | null | undefined): boolean {
  return Boolean(filter && filter.type === 'group' && nodeIsValid(filter))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeNodeID(value: unknown, prefix: 'condition' | 'group', seen: Set<string>): string {
  if (validNodeID(value)) {
    const id = value.trim()
    if (!seen.has(id)) {
      seen.add(id)
      return id
    }
  }
  return generateID(prefix, seen)
}

function sanitizeCondition(
  value: Record<string, unknown>,
  seen: Set<string>
): ThreadFilterCondition | null {
  if (!isThreadFilterField(value.field)) return null
  const operator = parseOperator(value.field, value.operator)
  if (!operator) return null
  const values = operator === 'has' || operator === 'none' ? [] : normalizeValues(value.values)
  if ((operator === 'in' || operator === 'not-in') && values.length === 0) return null
  const id = sanitizeNodeID(value.id, 'condition', seen)
  return { type: 'condition', id, field: value.field, operator, values }
}

function sanitizeGroup(
  value: Record<string, unknown>,
  seen: Set<string>
): ThreadFilterGroup | null {
  if (value.match !== 'all' && value.match !== 'any') return null
  if (!Array.isArray(value.children)) return null
  const children: ThreadFilterNode[] = []
  for (const child of value.children) {
    const sanitized = sanitizeNode(child, seen)
    if (sanitized) children.push(sanitized)
  }
  if (children.length === 0) return null
  const id = sanitizeNodeID(value.id, 'group', seen)
  return { type: 'group', id, match: value.match, children }
}

function sanitizeNode(value: unknown, seen: Set<string>): ThreadFilterNode | null {
  if (!isRecord(value)) return null
  if (value.type === 'condition') return sanitizeCondition(value, seen)
  if (value.type === 'group') return sanitizeGroup(value, seen)
  return null
}

/**
 * Read a stored filter, accepting a parsed value or its JSON string. Malformed
 * conditions and empty branches are dropped; valid nested groups survive.
 * Missing, duplicate, or unsafe node IDs are replaced with fresh unique IDs,
 * and unknown option values are kept for the editor rather than pruned.
 */
export function parseThreadFilter(value: unknown): ThreadFilter | null {
  let raw = value
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw) as unknown
    } catch {
      return null
    }
  }
  if (!isRecord(raw) || raw.type !== 'group') return null
  const group = sanitizeGroup(raw, new Set<string>())
  if (!group || group.children.length === 0) return null
  return group
}

/**
 * Convert the old per-space project filter. A selected list becomes one
 * `project in [...]` condition; an empty legacy list has no valid expression
 * and collapses to no filter, matching how the old toggle treated empties.
 */
export function threadFilterFromProjectFilter(legacy: ProjectFilter | null): ThreadFilter | null {
  if (legacy === null) return null
  const values = normalizeValues(legacy)
  if (values.length === 0) return null
  const condition = createThreadFilterCondition({
    field: 'project',
    operator: 'in',
    values,
  })
  return createThreadFilterGroup({
    match: 'all',
    children: [createThreadFilterGroup({ match: 'any', children: [condition] })],
  })
}

/**
 * Stable filter value for a device. `hostID` is never persisted because it can
 * change; the value comes from the device's type and name instead. Renaming a
 * device changes this key, so an old saved selection stops matching until it is
 * reselected. Two devices with the same type and name intentionally resolve to
 * the same filter value.
 */
export function threadFilterDeviceValue(device: Pick<ClaraSpaceDevice, 'type' | 'name'>): string {
  return `${device.type}:${device.name}`
}

/**
 * Build the option lists the filter editor shows. Order follows the supplied
 * contracts and duplicates are removed deterministically by value.
 */
export function buildThreadFilterOptions(context: ThreadFilterContext): ThreadFilterOptions {
  const project: ThreadFilterOption[] = []
  const seenProjects = new Set<string>()
  for (const item of context.projects) {
    if (!item.id || seenProjects.has(item.id)) continue
    seenProjects.add(item.id)
    project.push({ value: item.id, label: projectLabel(item) })
  }

  const harnessLabels = new Map<string, string>()
  const addHarness = (kind: string, label: string): void => {
    const value = kind.trim()
    if (!value) return
    const text = label.trim() || value
    const existing = harnessLabels.get(value)
    if (existing === undefined || existing === value) harnessLabels.set(value, text)
  }
  for (const location of context.locations) {
    addHarness(location.harnessKind, location.harnessLabel)
  }
  for (const device of context.devices) {
    for (const harness of device.harnesses) addHarness(harness.kind, harness.label)
  }
  const harness: ThreadFilterOption[] = [...harnessLabels].map(([value, label]) => ({
    value,
    label,
  }))

  const device: ThreadFilterOption[] = []
  const seenDevices = new Set<string>()
  for (const item of context.devices) {
    const value = threadFilterDeviceValue(item)
    if (seenDevices.has(value)) continue
    seenDevices.add(value)
    device.push({
      value,
      label: item.name.trim() || item.hostID || value,
      description: item.type,
    })
  }

  const caseOptions: ThreadFilterOption[] = []
  const seenCases = new Set<string>()
  for (const item of context.cases ?? []) {
    if (!item.id || seenCases.has(item.id)) continue
    seenCases.add(item.id)
    const closed = item.closedAt !== undefined
    caseOptions.push({
      value: item.id,
      label: closed ? `${item.name} · Closed` : item.name,
    })
  }

  return { project, harness, device, case: caseOptions }
}

type ResolvedThreadFilterValues = Record<ThreadFilterField, string | undefined>

function presentID(value: string | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined
}

function createThreadFilterResolver(
  context: ThreadFilterContext
): (thread: ClaraThread) => ResolvedThreadFilterValues {
  const kindByHarnessID = new Map<string, string>()
  const addKind = (harnessID: string, kind: string): void => {
    const id = harnessID.trim()
    const value = kind.trim()
    if (!id || !value || kindByHarnessID.has(id)) return
    kindByHarnessID.set(id, value)
  }
  for (const location of context.locations) {
    addKind(location.harnessID, location.harnessKind)
  }
  for (const device of context.devices) {
    for (const harness of device.harnesses) addKind(harness.harnessID, harness.kind)
  }

  const deviceByHostID = new Map<string, ClaraSpaceDevice>()
  for (const device of context.devices) {
    if (!deviceByHostID.has(device.hostID)) deviceByHostID.set(device.hostID, device)
  }

  return (thread: ClaraThread): ResolvedThreadFilterValues => {
    const location = threadLocation(thread, context.locations)
    const project = presentID(thread.projectID) ?? presentID(location?.projectID)
    const harnessID = presentID(thread.harnessID) ?? presentID(location?.harnessID)
    const harness =
      (harnessID ? kindByHarnessID.get(harnessID) : undefined) ?? presentID(location?.harnessKind)
    const device = location ? deviceByHostID.get(locationHostID(location)) : undefined
    return {
      project,
      harness,
      device: device ? threadFilterDeviceValue(device) : undefined,
      case: presentID(thread.caseID),
    }
  }
}

function conditionMatches(
  condition: ThreadFilterCondition,
  values: ResolvedThreadFilterValues
): boolean {
  const resolved = values[condition.field]
  if (condition.operator === 'has') return resolved !== undefined
  if (condition.operator === 'none') return resolved === undefined
  const member = resolved !== undefined && condition.values.includes(resolved)
  return condition.operator === 'not-in' ? !member : member
}

function nodeMatches(node: ThreadFilterNode, values: ResolvedThreadFilterValues): boolean {
  if (node.type === 'condition') return conditionMatches(node, values)
  if (node.match === 'all') return node.children.every((child) => nodeMatches(child, values))
  return node.children.some((child) => nodeMatches(child, values))
}

/** Whether one thread satisfies the expression. An absent or empty filter keeps it. */
export function threadFilterMatches(
  thread: ClaraThread,
  filter: ThreadFilter | null | undefined,
  context: ThreadFilterContext
): boolean {
  if (!filter || threadFilterIsEmpty(filter)) return true
  const resolve = createThreadFilterResolver(context)
  return nodeMatches(filter, resolve(thread))
}

/** Keep the threads that match, preserving their order. Inputs are not mutated. */
export function filterThreads(
  threads: readonly ClaraThread[],
  filter: ThreadFilter | null | undefined,
  context: ThreadFilterContext
): ClaraThread[] {
  if (!filter || threadFilterIsEmpty(filter)) return [...threads]
  const resolve = createThreadFilterResolver(context)
  return threads.filter((thread) => nodeMatches(filter, resolve(thread)))
}

export { THREAD_FILTER_FIELDS }
