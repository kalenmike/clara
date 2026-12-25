import type { ClaraForm, ClaraFormField, ClaraFormValue } from '@clara/api-contract'
import type { AcpElicitationParams, AcpSchemaProperty } from './acp/types.ts'

/** Antigravity pairs each question with a free-text field of this name. */
const OTHER = '_other'

type Properties = Record<string, AcpSchemaProperty>

export function toForm(
  id: string,
  threadID: string,
  params: AcpElicitationParams
): ClaraForm | undefined {
  const properties = params.requestedSchema?.properties ?? {}
  const required = params.requestedSchema?.required ?? []
  const fields = Object.entries(properties)
    .filter(([key]) => !isOther(key, properties))
    .map(([key, property]) =>
      toField(key, property, required.includes(key), `${key}${OTHER}` in properties)
    )
  const [first, ...rest] = fields
  if (!first) return undefined
  return {
    id,
    threadID,
    title: params.message?.trim() || 'Antigravity has a question',
    fields: [first, ...rest],
  }
}

/** Turn Clara's answer back into the content the requested schema describes. */
export function toContent(
  params: AcpElicitationParams,
  answer: Record<string, ClaraFormValue>
): Record<string, ClaraFormValue> {
  const properties = params.requestedSchema?.properties ?? {}
  const content: Record<string, ClaraFormValue> = {}
  for (const [key, value] of Object.entries(answer)) {
    const property = properties[key]
    if (!property || value === '') continue
    const options = choices(property)?.map((choice) => choice.value)
    const other = `${key}${OTHER}`
    if (!options || !(other in properties)) {
      content[key] = value
      continue
    }
    const values = (Array.isArray(value) ? value : [value]).map(String)
    const chosen = values.filter((item) => options.includes(item))
    const custom = values.filter((item) => !options.includes(item))
    if (chosen.length > 0) content[key] = Array.isArray(value) ? chosen : (chosen[0] ?? '')
    if (custom.length > 0) content[other] = custom.join(', ')
  }
  return content
}

function isOther(key: string, properties: Properties): boolean {
  return key.endsWith(OTHER) && key.slice(0, -OTHER.length) in properties
}

function toField(
  key: string,
  property: AcpSchemaProperty,
  required: boolean,
  custom: boolean
): ClaraFormField {
  const base = {
    key,
    title: property.title ?? key,
    ...(property.description ? { description: property.description } : {}),
    ...(required ? { required } : {}),
  }
  const options = choices(property)
  if (options && property.type === 'array') {
    return { ...base, type: 'multiselect', options, ...(custom ? { custom } : {}) }
  }
  if (property.type === 'boolean') return { ...base, type: 'boolean' }
  if (property.type === 'number' || property.type === 'integer') {
    return { ...base, type: property.type }
  }
  return {
    ...base,
    type: 'string',
    ...(typeof property.default === 'string' ? { default: property.default } : {}),
    ...(options ? { options, ...(custom ? { custom } : {}) } : {}),
  }
}

function choices(
  property: AcpSchemaProperty
): { value: string; label: string; description?: string }[] | undefined {
  const source = property.type === 'array' ? property.items : property
  const titled = property.oneOf ?? property.items?.anyOf
  if (titled) {
    return titled.map((option) => ({ value: option.const, label: option.title ?? option.const }))
  }
  return source?.enum?.map((value) => ({ value, label: value }))
}
