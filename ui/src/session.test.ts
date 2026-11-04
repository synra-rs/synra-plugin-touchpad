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
  expect(calls.slice(-2)).toEqual([
    { op: 'frame', nowMs: 2, contacts: [{ id: 1, x: 4, y: 5 }] },
    { op: 'frame', nowMs: 3, contacts: [] },
  ])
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
