import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { hostWith } from '../test/host'
import { useSession } from './session'

const scopes: ReturnType<typeof effectScope>[] = []
function controller(invoke: (args: Record<string, unknown>) => Promise<unknown>) {
  const scope = effectScope()
  scopes.push(scope)
  return scope.run(() => useSession(hostWith(invoke)))!
}
afterEach(async () => {
  scopes.splice(0).forEach(scope => scope.stop())
  await flushPromises()
  vi.useRealTimers()
})

it('waits for actual consent and serializes frames through the headless action', async () => {
  vi.useFakeTimers()
  const calls: Record<string, unknown>[] = []
  const session = controller(async (args) => {
    calls.push(args)
    return { session: 'owned', phase: args.op === 'connect' ? 'pending' : 'active' }
  })
  await session.connect('pc')
  expect(session.state.value.phase).toBe('pending')
  session.frame({ nowMs: 1, contacts: [] })
  expect(calls.map(call => call.op)).toEqual(['connect'])
  await vi.advanceTimersByTimeAsync(200)
  expect(session.state.value.phase).toBe('active')
  session.frame({ nowMs: 2, contacts: [{ id: 1, x: 4, y: 5 }] })
  session.frame({ nowMs: 3, contacts: [] })
  await flushPromises()
  expect(calls.at(-1)).toEqual({
    op: 'frames',
    frames: [
      { nowMs: 2, contacts: [{ id: 1, x: 4, y: 5 }] },
      { nowMs: 3, contacts: [] },
    ],
  })
})

it('ignores a late approval after the native host hides the page and closes its handle', async () => {
  let resolve!: (value: unknown) => void
  const calls: unknown[] = []
  const session = controller(async (args) => {
    calls.push(args.op)
    if (args.op === 'connect')
      return await new Promise((done) => { resolve = done })
    return { phase: 'idle' }
  })
  const opening = session.connect('pc')
  await flushPromises()
  window.dispatchEvent(new Event('synra:host-hidden'))
  resolve({ phase: 'active', session: 'late' })
  await opening
  await flushPromises()
  expect(session.state.value.phase).toBe('idle')
  expect(calls).toEqual(['connect', 'disconnect'])
})

it('disposal still dispatches cleanup after an outstanding request completes', async () => {
  const calls: unknown[] = []
  const session = controller(async (args) => {
    calls.push(args.op)
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  scopes[0]!.stop()
  await flushPromises()
  expect(calls).toEqual(['connect', 'disconnect'])
})

it('reports receiver refusal without showing a connected surface', async () => {
  vi.useFakeTimers()
  const session = controller(async args => ({ phase: args.op === 'connect' ? 'pending' : 'ended', session: 'owned', reason: 'declined' }))
  await session.connect('pc')
  await vi.advanceTimersByTimeAsync(200)
  expect(session.state.value.phase).toBe('ended')
  expect(session.error.value).toContain('没有允许')
})

it('renews an immediately active session only during idle gaps', async () => {
  vi.useFakeTimers()
  const calls: unknown[] = []
  const session = controller(async ({ op }) => {
    calls.push(op)
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  for (let i = 0; i < 10; i++) {
    await vi.advanceTimersByTimeAsync(100)
    session.frame({ nowMs: i * 100, contacts: [] })
    await flushPromises()
  }
  expect(calls).not.toContain('status')
  await vi.advanceTimersByTimeAsync(399)
  expect(calls).not.toContain('status')
  await vi.advanceTimersByTimeAsync(801)
  expect(calls.filter(op => op === 'status')).toHaveLength(3)
  window.dispatchEvent(new Event('blur'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(calls.at(-1)).toBe('disconnect')
  expect(vi.getTimerCount()).toBe(0)
})

it('separates queue time from host time even when a frame produces no receipt', async () => {
  vi.useFakeTimers()
  const session = controller(async ({ op }) => {
    if (op === 'frames')
      await new Promise(resolve => setTimeout(resolve, 12))
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  session.timing.reset(true)
  session.frame({ nowMs: 0, contacts: [] })
  await vi.advanceTimersByTimeAsync(0)
  session.frame({ nowMs: 0, contacts: [] })
  await vi.advanceTimersByTimeAsync(25)
  const { groups, missed } = session.timing.report()
  expect(missed).toBe(0)
  expect(groups).toMatchObject([
    { name: '页面排队', unit: '帧', count: 2, p50: { low: 0 }, p95: { high: 12 } },
    { name: '宿主调用', unit: '帧', count: 2, p50: { low: 12 }, p95: { high: 12 } },
  ])
})

it('bounds queued batches and preserves cancellation and the pending call', async () => {
  vi.useFakeTimers()
  const calls: Record<string, unknown>[] = []
  const session = controller(async (args) => {
    calls.push(args)
    if (args.op === 'frames')
      await new Promise(resolve => setTimeout(resolve, 12))
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  const send = (nowMs: number) => session.frame({ nowMs, contacts: [] })
  send(0)
  await vi.advanceTimersByTimeAsync(1)
  for (let n = 1; n <= 9; n++)
    send(n)
  session.cancelGesture()
  send(10)
  expect(calls[1].frames).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(60)
  expect(calls.map(call => call.op)).toEqual(['connect', 'frames', 'frames', 'frames', 'cancel', 'frames'])
  expect(calls[2].frames).toHaveLength(8)
  expect(calls.filter(call => call.frames).flatMap(call => call.frames))
    .toEqual(Array.from({ length: 11 }, (_, nowMs) => ({ nowMs, contacts: [] })))
})

it('lets the user retry after a rejected connection', async () => {
  vi.useFakeTimers()
  let attempts = 0
  const session = controller(async ({ op }) => {
    if (op === 'connect' && !attempts++)
      throw new Error('busy')
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  expect(session.pending.value).toBe(false)
  expect(session.error.value).toContain('另一台')
  await session.connect('pc')
  expect(session.state.value.phase).toBe('active')
  expect(session.error.value).toBe('')
})

it('reserves cleanup even on overflow and discards stale queued frames', async () => {
  vi.useFakeTimers()
  const calls: unknown[] = []
  const session = controller(async ({ op }) => {
    calls.push(op)
    return { phase: 'active', session: 'owned' }
  })
  await session.connect('pc')
  for (let i = 0; i < 33; i++)
    session.frame({ nowMs: i, contacts: [] })
  await flushPromises()
  expect(session.state.value.phase).toBe('ended')
  expect(calls.at(-1)).toBe('disconnect')
  expect(calls.filter(op => op === 'frames').length).toBeLessThanOrEqual(1)
  expect(vi.getTimerCount()).toBe(0)
})
