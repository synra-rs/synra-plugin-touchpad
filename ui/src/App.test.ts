import type { VueWrapper } from '@vue/test-utils'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, expect, it } from 'vitest'
import { computer, hostWith } from '../test/host'
import App from './App.vue'
import { computers } from './targets'

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  localStorage.clear()
})

it('checks the pointer grant only for the selected PC without starting a session', async () => {
  let connections = 0
  const host = hostWith(async () => {
    connections++
  })
  const queries: unknown[] = []
  host.device.pluginStatus = async (id, cap) => {
    queries.push([id, cap])
    return 'permissionRequired'
  }
  wrapper = mount(App, { props: { host } })
  await flushPromises()
  expect(queries).toHaveLength(0)
  await wrapper.get('select').setValue(computer.deviceId)
  await flushPromises()
  expect(queries).toEqual([[computer.deviceId, 'platform:control-pointer']])
  expect(wrapper.text()).toContain('控制鼠标')
  const connect = wrapper.get('.connection-row button')
  expect(connect.attributes('disabled')).toBeDefined()
  await connect.trigger('click')
  expect(connections).toBe(0)
})

it('offers an explicit computer selection, disabled pad and the five real gestures', async () => {
  wrapper = mount(App, { attachTo: document.body, props: { host: hostWith(async () => ({ phase: 'pending', session: 'owned' })) } })
  await flushPromises()
  expect(wrapper.get('[aria-label="触摸板区域"]').attributes('aria-disabled')).toBe('true')
  expect(wrapper.get('select').element.value).toBe('')
  expect(wrapper.findAll('#gestures li')).toHaveLength(5)
  await wrapper.get('select').setValue(computer.deviceId)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === '连接')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('等待电脑允许')
  expect(localStorage.getItem('synra-plugin-touchpad.last-computer')).toBeNull()
  expect(wrapper.get('[aria-label="触摸板区域"]').attributes('aria-disabled')).toBe('true')
  await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('未连接')
})

it('restores only an approved computer and requires a fresh connection after reopening', async () => {
  const calls: unknown[] = []
  const host = hostWith(async ({ op }) => {
    calls.push(op)
    return op === 'connect' ? { phase: 'active', session: 'owned' } : { phase: 'idle' }
  })
  wrapper = mount(App, { props: { host } })
  await flushPromises()
  await wrapper.get('select').setValue(computer.deviceId)
  await wrapper.findAll('button').find(button => button.text() === '连接')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('已连接')
  wrapper.unmount()
  await flushPromises()
  const offline = { ...computer, online: false }
  type Snapshot = Awaited<ReturnType<typeof host.device.list>>
  let change!: (devices: Snapshot) => void
  host.device.list = async () => [offline] as unknown as Snapshot
  host.device.onChange = (handler) => {
    change = handler
    return () => {}
  }
  wrapper = mount(App, { props: { host } })
  await flushPromises()
  expect(wrapper.get('select').element.value).toBe(computer.deviceId)
  expect(wrapper.text()).toContain('已离线')
  expect(wrapper.get('[aria-label="触摸板区域"]').attributes('aria-disabled')).toBe('true')
  change([computer] as unknown as Snapshot)
  await flushPromises()
  expect(wrapper.text()).not.toContain('已离线')
  expect(calls).toEqual(['connect', 'disconnect'])
  change([])
  await flushPromises()
  expect(wrapper.get('select').element.value).toBe('')
  expect(localStorage.getItem('synra-plugin-touchpad.last-computer')).toBeNull()
})

it('shows desktop receiver instructions and no pretend local touch surface', async () => {
  const host = hostWith(async () => null)
  host.env.hostKind = () => 'desktop'
  host.env.platform = () => 'windows'
  host.env.can = () => false
  wrapper = mount(App, { attachTo: document.body, props: { host } })
  expect(wrapper.text()).toContain('电脑接收端')
  expect(wrapper.text()).toContain('请先在此插件的权限中允许鼠标控制')
  expect(wrapper.find('[aria-label="触摸板区域"]').exists()).toBe(false)
})

it('recognizes desktop kind and rejects duplicated or malformed target identities', () => {
  expect(computers([computer])).toEqual([{ deviceId: computer.deviceId, displayName: computer.displayName, online: true }])
  expect(() => computers([computer, computer])).toThrow('invalid_devices')
  expect(() => computers([{ ...computer, deviceId: 'alias' }])).toThrow('invalid_devices')
  expect(computers([{ ...computer, platform: 'android' }])).toEqual([])
  expect(computers([{ ...computer, platform: 'linux' }])).toEqual([])
  expect(computers([{ ...computer, platform: 'macos' }])).toEqual([])
})
