import type { Frame, Touch } from './session'
import { onScopeDispose, ref } from 'vue'

const samplePeriod = 1000 / 60

/** RAF limits sampling to the display cadence; releases flush their final movement first. */
export function useSurface(active: () => boolean, send: (frame: Frame) => void, cancel: () => void) {
  const count = ref(0)
  const contacts = new Map<number, Touch>()
  let raf: number | undefined
  let nextSample = 0
  let hold: ReturnType<typeof setTimeout> | undefined

  function sample() {
    if (active())
      send({ nowMs: Math.floor(performance.now()), contacts: [...contacts.values()] })
  }
  // Wasm owns the gesture threshold. Only a stationary second tap needs another frame.
  function armHold(deadline?: number) {
    clearTimeout(hold)
    if (deadline === undefined || contacts.size !== 1 || !active())
      return
    hold = setTimeout(() => {
      if (contacts.size !== 1 || !active())
        return
      if (performance.now() < deadline)
        armHold(deadline)
      else
        sample()
    }, Math.max(0, Math.ceil(deadline - performance.now())))
  }
  function stopSampling() {
    clearTimeout(hold)
    if (raf !== undefined)
      cancelAnimationFrame(raf)
    raf = undefined
    nextSample = 0
  }
  function tick(now: number) {
    raf = undefined
    if (!active() || !contacts.size)
      return
    // Keep the cadence across fractional frame times, with no catch-up burst after a stall.
    if (now + 0.5 < nextSample) {
      raf = requestAnimationFrame(tick)
      return
    }
    nextSample = (nextSample === 0 || now - nextSample >= samplePeriod ? now : nextSample) + samplePeriod
    sample()
  }
  function start(event: PointerEvent) {
    if (!active() || contacts.size >= 2 || (event.pointerType !== 'touch' && event.button !== 0))
      return
    event.preventDefault()
    stopSampling()
    contacts.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
    count.value = contacts.size
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    sample()
  }
  function move(event: PointerEvent) {
    const previous = contacts.get(event.pointerId)
    if (!previous)
      return
    event.preventDefault()
    if (previous.x === event.clientX && previous.y === event.clientY)
      return
    contacts.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
    raf ??= requestAnimationFrame(tick)
  }
  function end(event: PointerEvent) {
    if (!contacts.has(event.pointerId))
      return
    event.preventDefault()
    stopSampling()
    contacts.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
    sample()
    contacts.delete(event.pointerId)
    count.value = contacts.size
    sample()
  }
  function clear() {
    contacts.clear()
    count.value = 0
    stopSampling()
  }
  function cancelled(event?: PointerEvent) {
    if (event && !contacts.has(event.pointerId))
      return
    clear()
    cancel()
  }
  onScopeDispose(clear)
  return { count, start, move, end, cancelled, clear, armHold }
}
