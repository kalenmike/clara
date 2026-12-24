/** Add spoken words after the current text, separated by one space. */
export function appendDictation(current: string, spoken: string): string {
  const words = spoken.trim()
  if (!words) return current
  const separator = current === '' || /\s$/.test(current) ? '' : ' '
  return `${current}${separator}${words}`
}
