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
})

it('offers an explicit computer selection, disabled pad and the five real gestures', async () => {
  wrapper = mount(App, { attachTo: document.body, props: { host: hostWith(async () => ({ phase: 'pending', session: 'owned' })) } })
  await flushPromises()
  expect(wrapper.get('[role="application"]').attributes('aria-disabled')).toBe('true')
  expect(wrapper.get('select').element.value).toBe('')
  expect(wrapper.findAll('#gestures li')).toHaveLength(5)
  await wrapper.get('select').setValue(computer.deviceId)
  await flushPromises()
  await wrapper.findAll('button').find(button => button.text() === '连接')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('等待电脑允许')
  expect(wrapper.get('[role="application"]').attributes('aria-disabled')).toBe('true')
  await wrapper.findAll('button').find(button => button.text() === '取消')!.trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('未连接')
})

it('shows desktop receiver instructions and no pretend local touch surface', async () => {
  const host = hostWith(async () => null)
  host.env.hostKind = () => 'desktop'
  host.env.platform = () => 'windows'
  host.env.can = () => false
  wrapper = mount(App, { attachTo: document.body, props: { host } })
  expect(wrapper.text()).toContain('电脑接收端')
  expect(wrapper.text()).toContain('请先在此插件的权限中允许鼠标控制')
  expect(wrapper.find('[role="application"]').exists()).toBe(false)
})

it('recognizes desktop kind and rejects duplicated or malformed target identities', () => {
  expect(computers([computer])).toEqual([{ deviceId: computer.deviceId, displayName: computer.displayName, online: true }])
  expect(() => computers([computer, computer])).toThrow('invalid_devices')
  expect(() => computers([{ ...computer, deviceId: 'alias' }])).toThrow('invalid_devices')
  expect(computers([{ ...computer, platform: 'android' }])).toEqual([])
})
