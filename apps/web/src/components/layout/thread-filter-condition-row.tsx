import { useId, useState } from 'react'
import { Button } from '@clara/ui/components/button'
import { Checkbox } from '@clara/ui/components/checkbox'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Text } from '@clara/ui/components/typography'
import { CaretDownIcon, TrashIcon } from '@phosphor-icons/react'
import {
  THREAD_FILTER_FIELDS,
  threadFilterOperatorsForField,
  type ThreadFilterCondition,
  type ThreadFilterConditionOperator,
  type ThreadFilterField,
  type ThreadFilterOption,
} from '@/features/threads/thread-filter'

const FIELD_LABELS: Record<ThreadFilterField, string> = {
  project: 'Project',
  harness: 'Harness',
  device: 'Device',
  case: 'Case',
}

function operatorLabel(field: ThreadFilterField, operator: ThreadFilterConditionOperator): string {
  if (operator === 'has') return 'has a Case'
  if (operator === 'none') return 'has no Case'
  if (field === 'case') return operator === 'in' ? 'is any of' : 'is none of'
  return operator === 'in' ? 'is one of' : 'is not one of'
}

type ValuePickerProps = {
  field: ThreadFilterField
  values: readonly string[]
  options: readonly ThreadFilterOption[]
  open: boolean
  onToggleOpen: () => void
  onChange: (values: string[]) => void
  rowLabel: string
}

function ValuePicker({
  field,
  values,
  options,
  open,
  onToggleOpen,
  onChange,
  rowLabel,
}: ValuePickerProps) {
  const baseID = useId()
  const [search, setSearch] = useState('')
  const knownValues = new Set(options.map((option) => option.value))
  const missing = [...new Set(values)].filter((value) => !knownValues.has(value))
  const allOptions: ThreadFilterOption[] = [
    ...options,
    ...missing.map<ThreadFilterOption>((value) => ({
      value,
      label: value,
      description: 'Unavailable',
    })),
  ]
  const query = search.trim().toLowerCase()
  const filtered = query
    ? allOptions.filter(
        (option) =>
          option.label.toLowerCase().includes(query) ||
          option.value.toLowerCase().includes(query) ||
          (option.description?.toLowerCase().includes(query) ?? false)
      )
    : allOptions

  const toggle = (value: string, checked: boolean) => {
    const selected = new Set(values)
    if (checked) selected.add(value)
    else selected.delete(value)
    const ordered: string[] = []
    for (const option of allOptions) {
      if (selected.delete(option.value)) ordered.push(option.value)
    }
    for (const existing of values) {
      if (selected.delete(existing)) ordered.push(existing)
    }
    for (const remaining of selected) ordered.push(remaining)
    onChange(ordered)
  }

  const count = values.length
  const triggerLabel =
    count === 0 ? 'Select values' : count === 1 ? '1 selected' : `${count} selected`

  return (
    <div className="min-w-0">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full justify-between sm:w-auto sm:min-w-40"
        aria-label={`Values for ${rowLabel}`}
        aria-expanded={open}
        onClick={() => {
          setSearch('')
          onToggleOpen()
        }}
      >
        <span className="truncate">{triggerLabel}</span>
        <CaretDownIcon
          className={
            open ? 'size-3.5 rotate-180 transition-transform' : 'size-3.5 transition-transform'
          }
        />
      </Button>
      {open && (
        <div className="mt-2 space-y-2 rounded-popover border border-border bg-popover p-2 shadow-sm">
          <Input
            value={search}
            placeholder="Search values"
            aria-label={`Search ${FIELD_LABELS[field].toLowerCase()} values for ${rowLabel}`}
            className="h-8"
            onChange={(event) => setSearch(event.target.value)}
          />
          <div className="max-h-44 space-y-0.5 overflow-y-auto">
            {filtered.length === 0 ? (
              <Text variant="caption" tone="muted" className="block px-1.5 py-2">
                No matching values.
              </Text>
            ) : (
              filtered.map((option, index) => {
                const optionID = `${baseID}-option-${index}`
                const unavailable = !knownValues.has(option.value)
                const checked = values.includes(option.value)
                return (
                  <Label
                    key={option.value}
                    htmlFor={optionID}
                    className="flex cursor-pointer items-start gap-2 rounded-control px-1.5 py-1.5 font-normal hover:state-hover"
                  >
                    <Checkbox
                      id={optionID}
                      checked={checked}
                      onCheckedChange={(next) => toggle(option.value, next === true)}
                      className="mt-0.5"
                      aria-label={unavailable ? `${option.value} (unavailable)` : option.label}
                    />
                    <span className="min-w-0 flex-1">
                      <Text as="span" variant="caption" className="block truncate">
                        {option.label}
                      </Text>
                      {unavailable ? (
                        <Text as="span" variant="micro" tone="muted" className="block truncate">
                          Unavailable
                        </Text>
                      ) : option.description ? (
                        <Text as="span" variant="micro" tone="muted" className="block truncate">
                          {option.description}
                        </Text>
                      ) : null}
                    </span>
                  </Label>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

type ThreadFilterConditionRowProps = {
  condition: ThreadFilterCondition
  groupIndex: number
  conditionIndex: number
  options: readonly ThreadFilterOption[]
  portalContainer: HTMLElement | null
  valuePanelOpen: boolean
  onToggleValuePanel: () => void
  onChange: (next: ThreadFilterCondition) => void
  onRemove: () => void
}

export function ThreadFilterConditionRow({
  condition,
  groupIndex,
  conditionIndex,
  options,
  portalContainer,
  valuePanelOpen,
  onToggleValuePanel,
  onChange,
  onRemove,
}: ThreadFilterConditionRowProps) {
  const rowLabel = `condition ${conditionIndex + 1} in group ${groupIndex + 1}`
  const membership = condition.operator === 'in' || condition.operator === 'not-in'

  const changeField = (value: string) => {
    const field = THREAD_FILTER_FIELDS.find((item) => item === value)
    if (!field) return
    const operator = threadFilterOperatorsForField(field)[0] ?? 'in'
    onChange({ ...condition, field, operator, values: [] })
  }

  const changeOperator = (value: string) => {
    const operator = threadFilterOperatorsForField(condition.field).find((item) => item === value)
    if (!operator) return
    const clearsValues = operator === 'has' || operator === 'none'
    onChange({
      ...condition,
      operator,
      values: clearsValues ? [] : condition.values,
    })
  }

  return (
    <div className="space-y-2 rounded-popover border border-border bg-background/60 p-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <div className="col-start-1 row-start-1 min-w-0">
          <Select value={condition.field} onValueChange={changeField}>
            <SelectTrigger
              size="sm"
              className="w-full min-w-0"
              aria-label={`Field for ${rowLabel}`}
            >
              <SelectValue>{FIELD_LABELS[condition.field]}</SelectValue>
            </SelectTrigger>
            <SelectContent container={portalContainer ?? undefined} position="popper" align="start">
              {THREAD_FILTER_FIELDS.map((field) => (
                <SelectItem key={field} value={field}>
                  {FIELD_LABELS[field]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2 col-start-1 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <Select value={condition.operator} onValueChange={changeOperator}>
            <SelectTrigger
              size="sm"
              className="w-full min-w-0"
              aria-label={`Operator for ${rowLabel}`}
            >
              <SelectValue>{operatorLabel(condition.field, condition.operator)}</SelectValue>
            </SelectTrigger>
            <SelectContent container={portalContainer ?? undefined} position="popper" align="start">
              {threadFilterOperatorsForField(condition.field).map((operator) => (
                <SelectItem key={operator} value={operator}>
                  {operatorLabel(condition.field, operator)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="col-start-2 row-start-1 shrink-0 text-muted-foreground hover:text-destructive sm:col-start-3 max-md:size-9"
          aria-label={`Remove ${rowLabel}`}
          title="Remove condition"
          onClick={onRemove}
        >
          <TrashIcon className="size-3.5" />
        </Button>
      </div>
      {membership && (
        <ValuePicker
          field={condition.field}
          values={condition.values}
          options={options}
          open={valuePanelOpen}
          onToggleOpen={onToggleValuePanel}
          onChange={(values) => onChange({ ...condition, values })}
          rowLabel={rowLabel}
        />
      )}
    </div>
  )
}
