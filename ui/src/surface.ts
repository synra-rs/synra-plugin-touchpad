import type { Frame, Touch } from './session'
import { onScopeDispose, ref } from 'vue'

/** RAF limits sampling to the display cadence; releases flush their final movement first. */
export function useSurface(active: () => boolean, send: (frame: Frame) => void, cancel: () => void) {
  const count = ref(0)
  const contacts = new Map<number, Touch>()
  let raf: number | undefined
  let lastSample = 0

  function sample() {
    if (active())
      send({ nowMs: Math.floor(performance.now()), contacts: [...contacts.values()].map(touch => ({ ...touch })) })
  }
  function tick(now: number) {
    raf = undefined
    if (!active() || !contacts.size)
      return
    if (now - lastSample >= 1000 / 60) {
      sample()
      lastSample = now
    }
    raf = requestAnimationFrame(tick)
  }
  function start(event: PointerEvent) {
    if (!active() || contacts.size >= 2 || (event.pointerType !== 'touch' && event.button !== 0))
      return
    event.preventDefault()
    contacts.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
    count.value = contacts.size
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    sample()
    raf ??= requestAnimationFrame(tick)
  }
  function move(event: PointerEvent) {
    if (contacts.has(event.pointerId)) {
      event.preventDefault()
      contacts.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY })
    }
  }
  function end(event: PointerEvent) {
    if (!contacts.has(event.pointerId))
      return
    move(event)
    sample()
    contacts.delete(event.pointerId)
    count.value = contacts.size
    sample()
    if (!contacts.size && raf !== undefined) {
      cancelAnimationFrame(raf)
      raf = undefined
    }
  }
  function clear() {
    contacts.clear()
    count.value = 0
    if (raf !== undefined)
      cancelAnimationFrame(raf)
    raf = undefined
  }
  function cancelled(event?: PointerEvent) {
    if (event && !contacts.has(event.pointerId))
      return
    clear()
    cancel()
  }
  onScopeDispose(clear)
  return { count, start, move, end, cancelled, clear }
}
