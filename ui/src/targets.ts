import type { DeviceTarget } from '@synra/client'
import type { TouchpadHost } from './host'
import { computed, ref } from 'vue'

export type Computer = Pick<DeviceTarget, 'deviceId' | 'displayName' | 'online'>
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Discovery may know only the desktop kind, rather than the remote OS. */
export function computers(value: unknown): Computer[] {
  if (!Array.isArray(value) || value.length > 256)
    throw new Error('invalid_devices')
  const seen = new Set<string>()
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new Error('invalid_devices')
    const row = item as Record<string, unknown>
    if (typeof row.deviceId !== 'string' || !uuid.test(row.deviceId) || seen.has(row.deviceId)
      || typeof row.displayName !== 'string' || !row.displayName.trim() || row.displayName.length > 256 || typeof row.online !== 'boolean') {
      throw new Error('invalid_devices')
    }
    seen.add(row.deviceId)
    if (!['windows', 'macos', 'linux', 'desktop'].includes(String(row.platform)))
      return []
    return [{ deviceId: row.deviceId as Computer['deviceId'], displayName: row.displayName, online: row.online }]
  })
}

export function useComputers(host: TouchpadHost | undefined) {
  const devices = ref<Computer[]>([])
  const selectedId = ref('')
  const pending = ref(false)
  const error = ref('')
  const selected = computed(() => devices.value.find(device => device.deviceId === selectedId.value))
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  async function refresh() {
    if (!host || pending.value)
      return
    pending.value = true
    error.value = ''
    const ticket = ++revision
    try {
      const value = await Promise.race([
        host.device.list(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 8000) }),
      ])
      if (ticket === revision) {
        devices.value = computers(value)
        if (!devices.value.some(device => device.deviceId === selectedId.value))
          selectedId.value = ''
      }
    }
    catch {
      if (ticket === revision)
        error.value = '无法读取电脑列表，请在 Synra 检查设备列表权限。'
    }
    finally {
      clearTimeout(timer)
      pending.value = false
    }
  }
  function dispose() {
    revision++
    clearTimeout(timer)
  }
  return { devices, selectedId, selected, pending, error, refresh, dispose }
}
