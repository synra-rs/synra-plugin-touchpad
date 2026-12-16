import type { SynraClient } from '@synra/client'
import type { Receipt } from './timing'

export type TouchpadHost = Pick<SynraClient, 'env' | 'device' | 'self'>

export function windowHost(): TouchpadHost | undefined {
  return typeof window === 'undefined' ? undefined : window.synra
}

export interface Status {
  phase: 'idle' | 'pending' | 'active' | 'ended'
  session?: string
  reason?: string | null
  acknowledged?: number
  holdUntilMs?: number
  receipts?: Receipt[]
  p50Ms?: number
  p95Ms?: number
  p99Ms?: number
}

export function decodeStatus(value: unknown): Status {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('invalid_status')
  const row = value as Record<string, unknown>
  if (!['idle', 'pending', 'active', 'ended'].includes(String(row.phase))
    || (row.phase !== 'idle' && typeof row.session !== 'string')) {
    throw new Error('invalid_status')
  }
  return row as unknown as Status
}

export function failure(reason: unknown): string {
  const message = typeof reason === 'string' ? reason : reason instanceof Error ? reason.message : ''
  if (/declined/.test(message))
    return '电脑没有允许本次控制。'
  if (/busy/.test(message))
    return '电脑正在接受另一台设备控制，请稍后重试。'
  if (/permission|grant|capability|trusted/.test(message))
    return '控制权限不可用，请在两端检查插件授权后重新连接。'
  if (/platform|supported/.test(message))
    return '这台设备暂不支持接收鼠标控制，请选择 Windows 电脑。'
  if (/queue|overflow/.test(message))
    return '输入处理跟不上操作，已停止控制，请重新连接。'
  if (/timed out|timeout/.test(message))
    return '连接超时，已停止控制，请重新连接。'
  if (/stopped|closed|hidden|cancelled/.test(message))
    return '本次控制已结束。'
  return '连接已中断，请确认电脑在线后重新连接。'
}
