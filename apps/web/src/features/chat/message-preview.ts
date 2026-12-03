/** The first non-empty line, used for a collapsed message preview. */
export function firstLine(text: string): string {
  const line = text.split('\n').find((value) => value.trim().length > 0)
  return line?.trim() ?? ''
}
