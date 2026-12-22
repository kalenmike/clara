import { readFile } from 'node:fs/promises'

/** Host-visible memory total and available bytes from one source. */
export type HostMemorySnapshot = {
  totalBytes: number
  freeBytes: number
}

export type TextReader = (path: string) => Promise<string>

const MEMINFO_PATH = '/proc/meminfo'

/**
 * Read Linux's /proc/meminfo directly. Node's os.totalmem/freemem read this
 * file, but Bun's os.totalmem uses sysinfo(), which bypasses container views
 * such as lxcfs. Reading the file keeps the adapter's numbers on the same
 * view as free, htop, and container-aware tools.
 */
export async function readLinuxMemory(
  read: TextReader = (path) => readFile(path, 'utf8')
): Promise<HostMemorySnapshot | undefined> {
  try {
    return parseMeminfo(await read(MEMINFO_PATH))
  } catch {
    return undefined
  }
}

function parseMeminfo(text: string): HostMemorySnapshot | undefined {
  let totalKb: number | undefined
  let availableKb: number | undefined
  let freeKb: number | undefined

  for (const line of text.split('\n')) {
    const [field, amount] = line.trim().split(/\s+/)
    if (!field || !amount) continue
    const value = Number(amount)
    if (!Number.isFinite(value) || value < 0) continue
    if (field === 'MemTotal:') totalKb = value
    else if (field === 'MemAvailable:') availableKb = value
    else if (field === 'MemFree:') freeKb = value
  }

  const free = availableKb ?? freeKb
  if (totalKb === undefined || totalKb <= 0 || free === undefined) return undefined
  return {
    totalBytes: totalKb * 1024,
    freeBytes: Math.min(free, totalKb) * 1024,
  }
}
