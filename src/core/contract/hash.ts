import { createHash } from 'node:crypto'

/**
 * 키 정렬 정규화. 배열 순서는 **보존**한다.
 *
 * 페이로드 해시는 `SOURCE`의 출처 증적이므로 **도착한 것**을 가리켜야 한다.
 * `scores` 정렬은 저장 단계의 처리이고 해시 대상이 아니다 — 정렬한 뒤 해시하면
 * society가 보낸 것과 다른 값을 증적이라고 남기게 된다.
 */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
}

export function payloadHash(data: unknown): string {
  return createHash('sha256').update(canonical(data), 'utf8').digest('hex')
}
