import type { Frame } from './session'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { useSurface } from './surface'

const scopes: ReturnType<typeof effectScope>[] = []

function pointer(id: number, x: number) {
  return {
    pointerId: id,
    pointerType: 'touch',
    clientX: x,
    clientY: 1,
    currentTarget: {},
    preventDefault() {},
  } as PointerEvent
}

function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const samples: Frame[] = []
  const cancel = vi.fn()
  const pad = scope.run(() => useSurface(() => true, frame => samples.push(frame), cancel))!
  return { pad, samples, cancel }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('does no stationary IPC except the single hold requested by the recognizer', () => {
  const { pad, samples } = setup()
  pad.start(pointer(1, 0))
  vi.advanceTimersByTime(1000)
  expect(samples).toHaveLength(1)
  pad.end(pointer(1, 0))
  pad.start(pointer(2, 0))
  pad.armHold(1120)
  vi.advanceTimersByTime(119)
  expect(samples).toHaveLength(4)
  vi.advanceTimersByTime(1000)
  expect(samples).toHaveLength(5)
  expect(samples.at(-1)?.nowMs).toBe(1120)
  expect(vi.getTimerCount()).toBe(0)
})

it('coalesces motion until the next display frame and flushes final positions before lifting', () => {
  const { pad, samples } = setup()
  pad.start(pointer(1, 0))
  pad.move(pointer(1, 4))
  pad.move(pointer(1, 10))
  vi.advanceTimersByTime(17)
  pad.start(pointer(2, 20))
  pad.move(pointer(2, 24))
  pad.end(pointer(2, 28))
  pad.end(pointer(1, 11))
  vi.advanceTimersByTime(100)
  expect(samples.map(sample => sample.contacts.map(contact => contact.x))).toEqual([
    [0],
    [10],
    [10, 20],
    [10, 28],
    [10],
    [11],
    [],
  ])
})

it('drops queued movement and the hold timer on pointer cancellation', () => {
  const { pad, samples, cancel } = setup()
  pad.start(pointer(2, 0))
  pad.armHold(120)
  pad.move(pointer(2, 32))
  pad.cancelled(pointer(2, 32))
  vi.advanceTimersByTime(200)
  expect(samples).toHaveLength(1)
  expect(cancel).toHaveBeenCalledOnce()
  expect(pad.count.value).toBe(0)
})

it.each([60, 90, 120])('keeps the intended cadence on a %i Hz display', (hz) => {
  let callback: FrameRequestCallback | undefined
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    callback = fn
    return 1
  })
  const { pad, samples } = setup()
  pad.start(pointer(1, 0))
  for (let index = 1; index <= hz; index++) {
    pad.move(pointer(1, index))
    const tick = callback
    callback = undefined
    tick?.(Math.round(index * 10000 / hz) / 10)
  }
  expect(samples.length - 1).toBe(60)
})
