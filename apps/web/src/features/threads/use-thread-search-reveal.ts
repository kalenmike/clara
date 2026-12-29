import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useReducer,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type Ref,
} from 'react'

export type ThreadSearchRevealHandle = {
  focus: () => void
}

export type ThreadSearchRevealAction =
  | { type: 'activate' }
  | { type: 'collapse' }
  | { type: 'edit' }
  | { type: 'blur'; valueLength: number; focusInside: boolean }
  | { type: 'outside-pointer'; valueLength: number }

export function threadSearchRevealReducer(
  open: boolean,
  action: ThreadSearchRevealAction
): boolean {
  switch (action.type) {
    case 'activate':
      return true
    case 'collapse':
      return false
    case 'edit':
      return open
    case 'blur':
      return action.focusInside || action.valueLength > 0 ? open : false
    case 'outside-pointer':
      return action.valueLength > 0 ? open : false
  }
}

export function useThreadSearchReveal({
  ref,
  value,
  onChange,
}: {
  ref?: Ref<ThreadSearchRevealHandle>
  value: string
  onChange: (value: string) => void
}) {
  const [open, dispatch] = useReducer(threadSearchRevealReducer, false)
  const inputId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const clear = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true })
    onChange('')
    dispatch({ type: 'collapse' })
  }, [onChange])

  useImperativeHandle(
    ref,
    () => ({
      focus() {
        if (open) inputRef.current?.focus({ preventScroll: true })
        else triggerRef.current?.focus({ preventScroll: true })
      },
    }),
    [open]
  )

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open || value.length > 0) return
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return
      dispatch({ type: 'outside-pointer', valueLength: value.length })
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => document.removeEventListener('pointerdown', handlePointerDown, true)
  }, [open, value.length])

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!open) return
    dispatch({
      type: 'blur',
      valueLength: value.length,
      focusInside: event.currentTarget.contains(event.relatedTarget as Node | null),
    })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open || event.key !== 'Escape' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    clear()
  }

  const handleChange = (next: string) => {
    dispatch({ type: 'edit' })
    onChange(next)
  }

  const handleTrigger = () => {
    if (open) inputRef.current?.focus({ preventScroll: true })
    else dispatch({ type: 'activate' })
  }

  return {
    open,
    inputId,
    rootRef,
    triggerRef,
    inputRef,
    clear,
    handleBlur,
    handleChange,
    handleKeyDown,
    handleTrigger,
  }
}
