import type { TouchpadHost } from './host'
import { deviceOptions, useDeviceOptions } from '@synra/theme/vue'
import { computed, watch } from 'vue'

const preference = 'synra-plugin-touchpad.last-computer'

/** Only Windows currently receives pointer input. Some peers advertise the generic desktop kind. */
export function computers(value: unknown) {
  return deviceOptions(value, (device, platform) => {
    if (platform === 'windows' || platform === 'desktop')
      return device
    if (typeof platform !== 'string' || !['android', 'ios', 'linux', 'macos', 'headless'].includes(platform))
      throw new Error('invalid_devices')
    return undefined
  })
}

function remember(id: string) {
  try {
    if (id)
      localStorage.setItem(preference, id)
    else
      localStorage.removeItem(preference)
  }
  catch {
    // The page can still connect with storage disabled.
  }
}

export function useComputers(host: TouchpadHost | undefined) {
  const options = useDeviceOptions(host?.device, computers)
  const { devices, selectedId, failure } = options
  let restore = true
  watch(failure, (reason) => {
    if (reason && typeof reason === 'object' && 'code' in reason && reason.code === 'capability_denied')
      remember('')
  })
  watch(devices, (list) => {
    if (failure.value)
      return
    try {
      const saved = localStorage.getItem(preference)
      if (saved && !list.some(device => device.deviceId === saved))
        remember('')
      else if (restore && !selectedId.value && saved)
        selectedId.value = saved
    }
    catch {
      // A missing preference leaves the choice to the user.
    }
    restore = false
  })
  const error = computed(() => {
    const reason = failure.value
    if (!reason)
      return ''
    if (reason instanceof Error && reason.message === 'timeout')
      return '读取电脑列表超时，请刷新重试。'
    if (typeof reason === 'object' && 'code' in reason && reason.code === 'capability_denied')
      return '请在 Synra 的插件权限中允许读取设备列表，再返回这里刷新。'
    return '无法读取电脑列表，请刷新重试。'
  })
  return { ...options, error, remember }
}
