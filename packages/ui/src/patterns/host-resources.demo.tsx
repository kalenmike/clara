import { HostResourceDevice, type HostResourceMetrics } from './host-resources'

const now = Date.parse('2026-12-29T12:00:00Z')

const onlineResources: HostResourceMetrics = {
  sampledAt: '2026-12-29T11:59:48Z',
  platform: 'linux',
  arch: 'x64',
  cpu: {
    cores: 8,
    hostCores: 12,
    usagePercent: 42,
    source: 'cgroup',
    load1: 1.2,
    load5: 0.9,
    load15: 0.7,
  },
  memory: {
    totalBytes: 8 * 1024 ** 3,
    freeBytes: 3 * 1024 ** 3,
    usedPercent: 62.5,
    source: 'cgroup',
    hostTotalBytes: 32 * 1024 ** 3,
    processRssBytes: 256 * 1024 ** 2,
  },
  disks: [
    {
      label: 'Home',
      path: '/home/clara',
      totalBytes: 512 * 1024 ** 3,
      freeBytes: 210 * 1024 ** 3,
      usedPercent: 59,
    },
    {
      label: 'Data',
      path: '/srv/clara',
      totalBytes: 2 * 1024 ** 4,
      freeBytes: 1.5 * 1024 ** 4,
      usedPercent: 25,
    },
  ],
}

export default function HostResourcesDemo() {
  return (
    <div className="flex flex-col gap-4">
      <HostResourceDevice
        hostname="studio-mac-mini"
        connectionType="local"
        status="online"
        resources={onlineResources}
        now={now}
      />
      <HostResourceDevice
        hostname="build-server"
        connectionType="relay"
        status="offline"
        now={now}
      />
    </div>
  )
}
