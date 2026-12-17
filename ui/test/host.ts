import type { TouchpadHost } from '../src/host'

export const computer = { deviceId: '11111111-1111-4111-8111-111111111111', displayName: '我的电脑', platform: 'desktop', online: true } as const

export function hostWith(invoke: (args: Record<string, unknown>) => Promise<unknown>): TouchpadHost {
  return {
    self: {
      async invoke<Args, Result>(_action: string, args?: Args) { return await invoke(args as Record<string, unknown>) as Result },
      async actions() { return [{ name: 'touchpad' }] },
    },
    device: {
      pluginStatus: async () => 'enabled',
      openPluginSync: async () => undefined,
      list: async () => [computer as unknown as Awaited<ReturnType<TouchpadHost['device']['list']>>[number]],
      send: async () => { throw new Error('unsupported') },
      broadcast: async () => { throw new Error('unsupported') },
      onChange: () => () => {},
      pick: async () => { throw new Error('unsupported') },
      supported: [],
    },
    env: {
      webview: () => ({ kind: 'android-webview', version: null }),
      hostKind: () => 'mobile',
      platform: () => 'android',
      locale: () => 'zh-CN',
      darkMode: () => true,
      appVersion: () => '0.1.0',
      sdkVersion: () => '1.0.0',
      platformSupports: () => false,
      hostSupports: () => false,
      can: () => true,
    },
  }
}
