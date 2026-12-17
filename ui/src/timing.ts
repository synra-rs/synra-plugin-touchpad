export interface Receipt {
  first: number
  last: number
  kind: 'move' | 'scroll' | 'click' | 'button'
  ageUs: number
}

interface Range { low: number, high: number }
const labels = { move: '移动', scroll: '滚动', click: '点击', button: '按下或松开' }
const queueLabel = '页面排队'
const rpcLabel = '宿主调用'
const capacity = 4096

function summarize(name: string, samples: Range[]) {
  const low = samples.map(item => item.low).sort((a, b) => a - b)
  const high = samples.map(item => item.high).sort((a, b) => a - b)
  const percentile = (fraction: number) => {
    const index = Math.ceil(fraction * samples.length) - 1
    return { low: low[index], high: high[index] }
  }
  const unit = name === queueLabel || name === rpcLabel ? '帧' : '包'
  return { name, unit, count: samples.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) }
}

/** No per-frame logging. Only keep monotonic times and command categories while measuring. */
export function createTiming() {
  let serial = 0
  let enabled = false
  let missed = 0
  const times = new Map<number, number>()
  const groups = new Map<string, Range[]>()
  const cursors = new Map<string, number>()

  function reset(start: boolean) {
    enabled = start
    times.clear()
    groups.clear()
    cursors.clear()
    missed = 0
  }

  function sample() {
    if (!enabled)
      return
    const id = ++serial
    times.set(id, performance.now())
    times.delete(id - 256)
    return id
  }

  function add(name: string, low: number, high: number) {
    let group = groups.get(name)
    if (!group) {
      group = []
      groups.set(name, group)
    }
    const index = cursors.get(name) ?? 0
    group[index] = { low: Math.max(0, low), high: Math.max(0, high) }
    cursors.set(name, (index + 1) % capacity)
  }

  function observe(receipts: Receipt[], sent: number, received: number, frames?: readonly { sampleId?: number }[]) {
    if (!enabled)
      return
    // A frame may produce no command or acknowledge an older frame. Measure it independently.
    for (const { sampleId } of frames ?? []) {
      const sampled = sampleId === undefined ? undefined : times.get(sampleId)
      if (sampled !== undefined) {
        add(queueLabel, sent - sampled, sent - sampled)
        add(rpcLabel, received - sent, received - sent)
      }
    }
    for (const { first, last, ageUs, kind } of receipts) {
      const oldest = times.get(first)
      const latest = times.get(last)
      if (oldest === undefined || latest === undefined || !Number.isSafeInteger(ageUs)
        || ageUs < 0 || !Object.hasOwn(labels, kind)) {
        missed++
        continue
      }
      // The host serialized ageUs somewhere inside this RPC. Subtract the time since the ACK
      // from both ends of that interval, allowing for the host's whole-microsecond truncation.
      const low = sent - (ageUs + 1) / 1000
      const high = received - ageUs / 1000
      add(labels[kind], low - oldest, high - oldest)
      if (kind === 'move' || kind === 'scroll')
        add(`${labels[kind]}（末帧）`, low - latest, high - latest)
      times.delete(first)
      times.delete(last)
    }
  }

  function report() {
    return { missed, groups: Array.from(groups, ([name, rows]) => summarize(name, rows)) }
  }

  return { reset, sample, observe, report }
}
