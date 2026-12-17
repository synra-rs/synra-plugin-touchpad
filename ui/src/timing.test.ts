import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { createTiming } from './timing'
import TimingPanel from './TimingPanel.vue'

afterEach(() => vi.useRealTimers())

it('subtracts the idle wait and reports both ends of a merged movement', () => {
  vi.useFakeTimers()
  const timing = createTiming()
  expect(timing.sample()).toBeUndefined()
  timing.reset(true)
  const first = timing.sample()!
  vi.advanceTimersByTime(12)
  const last = timing.sample()!
  timing.observe([{ first, last, ageUs: 380000, kind: 'move' }], 400, 402)
  const { groups, missed } = timing.report()
  expect(missed).toBe(0)
  expect(groups[0].p95.low).toBeCloseTo(19.999)
  expect(groups[0].p95.high).toBe(22)
  expect(groups[1].p95.low).toBeCloseTo(7.999)
  expect(groups[1].p95.high).toBe(10)
})

it('keeps frame and receipt measurements separate across recording boundaries', () => {
  vi.useFakeTimers()
  const timing = createTiming()
  timing.reset(true)
  const stale = timing.sample()!
  timing.reset(true)
  timing.observe([], 2, 5, [{ sampleId: stale }])
  const id = timing.sample()!
  timing.observe([], 6, 14, [{ sampleId: id }])
  timing.observe([{ first: id, last: id, ageUs: 1000, kind: 'click' }], 17, 20)
  expect(timing.report()).toMatchObject({
    missed: 0,
    groups: [
      { unit: '帧', count: 1, p95: { low: 6, high: 6 } },
      { unit: '帧', count: 1, p95: { low: 8, high: 8 } },
      { name: '点击', unit: '包', count: 1, p95: { high: 19 } },
    ],
  })
})

it('does not match stale samples after restarting and bounds the distribution', () => {
  vi.useFakeTimers()
  const timing = createTiming()
  timing.reset(true)
  const stale = timing.sample()!
  timing.reset(true)
  for (let i = 1; i <= 4100; i++) {
    const id = timing.sample()!
    timing.observe([{ first: id, last: id, ageUs: 0, kind: 'click' }], i, i + 1)
  }
  timing.observe([{ first: stale, last: stale, ageUs: 0, kind: 'click' }], 1, 2)
  const result = timing.report()
  expect(result.missed).toBe(1)
  expect(result.groups[0].count).toBe(4096)
  expect(result.groups[0].p50.high).toBe(2053)
})

it('measures only by choice and keeps the result when control ends', async () => {
  vi.useFakeTimers()
  const timing = createTiming()
  const panel = mount(TimingPanel, { props: { timing, active: true } })
  await panel.get('button').trigger('click')
  const id = timing.sample()!
  timing.observe([{ first: id, last: id, ageUs: 10000, kind: 'click' }], 21, 23)
  await panel.setProps({ active: false })
  expect(panel.text()).toContain('点击 · 1 包')
  expect(panel.text()).toContain('P95 11.0–13.0')
  expect(timing.sample()).toBeUndefined()
  panel.unmount()
})
