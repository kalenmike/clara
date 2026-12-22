import { describe, expect, it } from 'vitest'
import { readCgroupV2, type CgroupReader } from '../src/cgroup.ts'

const ROOT = '/sys/fs/cgroup'

function reader(files: Record<string, string>): CgroupReader {
  return async (path) => {
    const value = files[path]
    if (value === undefined) throw new Error(`ENOENT: ${path}`)
    return value
  }
}

describe('readCgroupV2', () => {
  it('reads memory and CPU limits from a cgroup v2 root', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/\n',
        [`${ROOT}/memory.max`]: '4294967296\n',
        [`${ROOT}/memory.current`]: '3221225472\n',
        [`${ROOT}/cpu.max`]: '200000 100000\n',
        [`${ROOT}/cpu.stat`]: 'usage_usec 12345\nuser_usec 10000\nsystem_usec 2345\n',
      })
    )

    expect(snapshot).toEqual({
      memory: { limitBytes: 4_294_967_296, usedBytes: 3_221_225_472 },
      cpu: { quotaCores: 2, usageUsec: 12_345 },
    })
  })

  it('follows the process cgroup path below the unified root', async () => {
    const paths: string[] = []
    const read: CgroupReader = async (path) => {
      paths.push(path)
      if (path === '/proc/self/cgroup') return '0::/user.slice/session-1.scope\n'
      if (path.endsWith('memory.max')) return 'max\n'
      if (path.endsWith('memory.current')) return '1024\n'
      if (path.endsWith('cpu.max')) return 'max 100000\n'
      if (path.endsWith('cpu.stat')) return 'usage_usec 42\n'
      throw new Error('ENOENT')
    }

    const snapshot = await readCgroupV2(read)
    expect(paths).toContain(`${ROOT}/user.slice/session-1.scope/memory.max`)
    expect(snapshot).toEqual({ cpu: { usageUsec: 42 } })
  })

  it('uses a finite memory limit from an ancestor cgroup and subtracts inactive_file', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/user.slice/session-1.scope\n',
        [`${ROOT}/user.slice/session-1.scope/memory.max`]: 'max\n',
        [`${ROOT}/user.slice/session-1.scope/memory.current`]: '1024\n',
        [`${ROOT}/user.slice/memory.max`]: 'max\n',
        [`${ROOT}/user.slice/memory.current`]: '2048\n',
        [`${ROOT}/memory.max`]: '4294967296\n',
        [`${ROOT}/memory.current`]: '3221225472\n',
        [`${ROOT}/memory.stat`]:
          'anon 1000000\nfile 2000000\ninactive_file 1073741824\nslab_reclaimable 4096\n',
      })
    )

    expect(snapshot).toEqual({
      memory: {
        limitBytes: 4_294_967_296,
        usedBytes: 2_147_483_648,
      },
    })
  })

  it('picks the tightest memory limit across the cgroup hierarchy', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/user.slice/session-1.scope\n',
        [`${ROOT}/user.slice/session-1.scope/memory.max`]: '8589934592\n',
        [`${ROOT}/user.slice/session-1.scope/memory.current`]: '6442450944\n',
        [`${ROOT}/user.slice/memory.max`]: '4294967296\n',
        [`${ROOT}/user.slice/memory.current`]: '3221225472\n',
        [`${ROOT}/user.slice/memory.stat`]: 'inactive_file 1073741824\n',
        [`${ROOT}/memory.max`]: 'max\n',
        [`${ROOT}/memory.current`]: '1024\n',
      })
    )

    expect(snapshot?.memory).toEqual({
      limitBytes: 4_294_967_296,
      usedBytes: 2_147_483_648,
    })
  })

  it('uses a CPU quota from an ancestor cgroup with that cgroup usage', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/user.slice/session-1.scope\n',
        [`${ROOT}/user.slice/session-1.scope/cpu.max`]: 'max 100000\n',
        [`${ROOT}/user.slice/session-1.scope/cpu.stat`]: 'usage_usec 10\n',
        [`${ROOT}/user.slice/cpu.max`]: '200000 100000\n',
        [`${ROOT}/user.slice/cpu.stat`]: 'usage_usec 5000\n',
        [`${ROOT}/cpu.max`]: 'max 100000\n',
        [`${ROOT}/cpu.stat`]: 'usage_usec 999999\n',
      })
    )

    expect(snapshot).toEqual({ cpu: { quotaCores: 2, usageUsec: 5_000 } })
  })

  it('returns undefined without a cgroup v2 entry', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '1:memory:/foo\n2:cpu:/bar\n',
      })
    )
    expect(snapshot).toBeUndefined()
  })

  it('ignores unlimited values and unreadable files', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/\n',
        [`${ROOT}/memory.max`]: 'max\n',
        [`${ROOT}/memory.current`]: '1024\n',
        [`${ROOT}/cpu.max`]: 'max 100000\n',
      })
    )
    expect(snapshot).toBeUndefined()
  })

  it('rejects a cgroup path that tries to escape the unified root', async () => {
    const snapshot = await readCgroupV2(
      reader({
        '/proc/self/cgroup': '0::/../../etc\n',
      })
    )
    expect(snapshot).toBeUndefined()
  })
})
