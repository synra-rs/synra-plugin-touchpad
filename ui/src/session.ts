import type { Status, TouchpadHost } from './host'
import { onScopeDispose, ref, shallowRef } from 'vue'
import { decodeStatus, failure } from './host'

export interface Touch { id: number, x: number, y: number }
export interface Frame { nowMs: number, contacts: Touch[] }

/** Ordered, bounded IPC. Contact transitions never overtake a previous Wasm action. */
export function useSession(host: TouchpadHost | undefined) {
  const state = shallowRef<Status>({ phase: 'idle' })
  const error = ref('')
  const pending = ref(false)
  let revision = 0
  let tail: Promise<unknown> = Promise.resolve()
  let queued = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let disposed = false

  function stopTimer() {
    clearInterval(timer)
    timer = undefined
  }

  function invoke(request: Record<string, unknown>, ticket: number, cleanup = false): Promise<Status> {
    if (!host || queued >= 32)
      return Promise.reject(new Error('input queue overflow'))
    queued++
    const call = tail.catch(() => {}).then(async () => {
      if (ticket !== revision || (disposed && !cleanup))
        throw new Error('stale')
      const answer = await host.self.invoke('touchpad', request)
      return decodeStatus(answer)
    })
    tail = call.finally(() => {
      queued--
    }).catch(() => {})
    return call
  }

  function update(next: Status, ticket: number) {
    if (ticket !== revision || disposed)
      return
    state.value = next
    if (next.phase === 'ended') {
      stopTimer()
      error.value = failure(next.reason)
    }
  }

  function fail(reason: unknown, ticket: number) {
    if (ticket !== revision || disposed)
      return
    stopTimer()
    error.value = failure(reason)
    state.value = { ...state.value, phase: 'ended' }
    const cleanup = ++revision
    void invoke({ op: 'disconnect' }, cleanup).catch(() => {})
  }

  async function connect(target: string) {
    if (!host || pending.value || disposed)
      return
    const ticket = ++revision
    stopTimer()
    pending.value = true
    error.value = ''
    try {
      update(await invoke({ op: 'connect', target }, ticket), ticket)
      if (ticket === revision && state.value.phase === 'pending') {
        timer = setInterval(() => {
          if (queued || disposed)
            return
          void invoke({ op: 'status' }, ticket).then(next => update(next, ticket)).catch(reason => fail(reason, ticket))
        }, 200)
      }
    }
    catch (reason) { fail(reason, ticket) }
    finally {
      if (ticket === revision)
        pending.value = false
    }
  }

  function disconnect() {
    stopTimer()
    const ticket = ++revision
    state.value = { phase: 'idle' }
    pending.value = false
    void invoke({ op: 'disconnect' }, ticket, true).catch(() => {})
  }

  function frame(frame: Frame) {
    if (state.value.phase !== 'active')
      return
    const ticket = revision
    void invoke({ op: 'frame', ...frame }, ticket).then(next => update(next, ticket)).catch(reason => fail(reason, ticket))
  }

  function cancelGesture() {
    if (state.value.phase !== 'active')
      return
    const ticket = revision
    void invoke({ op: 'cancel' }, ticket).then(next => update(next, ticket)).catch(reason => fail(reason, ticket))
  }

  function hidden() {
    disconnect()
  }
  function visibility() {
    if (document.hidden)
      hidden()
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', hidden)
  window.addEventListener('blur', hidden)
  window.addEventListener('synra:host-hidden', hidden)
  onScopeDispose(() => {
    disconnect()
    disposed = true
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', hidden)
    window.removeEventListener('blur', hidden)
    window.removeEventListener('synra:host-hidden', hidden)
  })
  return { state, error, pending, connect, disconnect, frame, cancelGesture }
}
