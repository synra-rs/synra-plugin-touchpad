import type { Status, TouchpadHost } from './host'
import { onScopeDispose, ref, shallowRef } from 'vue'
import { decodeStatus, failure } from './host'
import { createTiming } from './timing'

export interface Touch { id: number, x: number, y: number }
export interface Frame { nowMs: number, contacts: Touch[] }

const CONSENT_CHECK_MS = 200
// A frame also renews the host's 750 ms lease. Keep headroom for IPC and scheduling.
const KEEPALIVE_MS = 400

/** Ordered, bounded IPC. Contact transitions never overtake a previous Wasm action. */
export function useSession(host: TouchpadHost | undefined) {
  const state = shallowRef<Status>({ phase: 'idle' })
  const error = ref('')
  const pending = ref(false)
  const timing = createTiming()
  let revision = 0
  let tail: Promise<unknown> = Promise.resolve()
  let queued = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastCall = 0
  let disposed = false

  function stopTimer() {
    clearTimeout(timer)
    timer = undefined
  }

  function invoke(request: Record<string, unknown>, ticket: number, cleanup = false): Promise<Status> {
    if (!host || (!cleanup && queued >= 32))
      return Promise.reject(new Error('input queue overflow'))
    queued++
    const call = tail.then(async () => {
      if (ticket !== revision || (disposed && !cleanup))
        throw new Error('stale')
      lastCall = performance.now()
      const answer = await host.self.invoke('touchpad', request)
      const status = decodeStatus(answer)
      if (ticket === revision && (request.sampleId !== undefined || status.receipts?.length)) {
        const frameId = typeof request.sampleId === 'number' ? request.sampleId : undefined
        timing.observe(Array.isArray(status.receipts) ? status.receipts : [], lastCall, performance.now(), frameId)
      }
      return status
    })
    tail = call.finally(() => {
      queued--
    }).catch(() => {})
    return call
  }

  function schedule(ticket: number) {
    if (timer !== undefined || disposed || ticket !== revision)
      return
    const phase = state.value.phase
    if (phase !== 'pending' && phase !== 'active')
      return
    const interval = phase === 'pending' ? CONSENT_CHECK_MS : KEEPALIVE_MS
    const remaining = () => lastCall + interval - performance.now()
    timer = setTimeout(() => {
      timer = undefined
      // The in-flight action will schedule the next check when it returns.
      if (queued || disposed || ticket !== revision)
        return
      if (remaining() > 0)
        schedule(ticket)
      else
        dispatch({ op: 'status' }, ticket)
    }, Math.ceil(Math.max(0, remaining())))
  }

  function update(next: Status, ticket: number) {
    if (ticket !== revision || disposed)
      return
    if (state.value.phase !== next.phase)
      stopTimer()
    state.value = next
    if (next.phase === 'ended') {
      error.value = failure(next.reason)
      ++revision
      return
    }
    schedule(ticket)
  }

  function fail(reason: unknown, ticket: number) {
    if (ticket !== revision || disposed)
      return
    stopTimer()
    pending.value = false
    error.value = failure(reason)
    state.value = { ...state.value, phase: 'ended' }
    const cleanup = ++revision
    void invoke({ op: 'disconnect' }, cleanup, true).catch(() => {})
  }

  function dispatch(request: Record<string, unknown>, ticket: number) {
    void invoke(request, ticket).then(next => update(next, ticket)).catch(reason => fail(reason, ticket))
  }

  async function connect(target: string) {
    if (!host || pending.value || disposed)
      return
    const ticket = ++revision
    stopTimer()
    pending.value = true
    error.value = ''
    try {
      const result = await invoke({ op: 'connect', target }, ticket)
      if (ticket === revision)
        pending.value = false
      update(result, ticket)
    }
    catch (reason) { fail(reason, ticket) }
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
    const sampleId = timing.sample()
    const request = { op: 'frame', ...frame }
    dispatch(sampleId === undefined ? request : { ...request, sampleId }, revision)
  }

  function cancelGesture() {
    if (state.value.phase !== 'active')
      return
    dispatch({ op: 'cancel' }, revision)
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
  return { state, error, pending, connect, disconnect, frame, cancelGesture, timing }
}
