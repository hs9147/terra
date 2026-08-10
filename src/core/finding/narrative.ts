/**
 * 서술 — **수치는 생성하지 않는다.**
 *
 * `FINDING.narrative`의 수치는 `COMPUTATION` 참조로만 삽입된다(I-1). 그래서
 * 서술은 **토큰이 든 형판**이고, 토큰만이 수치를 낳는다.
 *
 * **형판의 글자 부분에는 숫자를 쓸 수 없다.** 손으로 적은 수치와 계산에서 온
 * 수치를 나중에 구분할 방법이 없기 때문이다 — 형판 단계에서 막는다.
 *
 * 이 파일은 코어다. DB도 시계도 모른다.
 */

/** `{{key/field}}` 또는 `{{period}}`. */
const TOKEN = /\{\{([^}]+)\}\}/g

export type TokenRef =
  | { kind: 'value'; indicatorKey: string; field: string }
  | { kind: 'period' }

export function parseTokens(template: string): TokenRef[] {
  const refs: TokenRef[] = []
  for (const m of template.matchAll(TOKEN)) {
    const body = m[1]!.trim()
    if (body === 'period') {
      refs.push({ kind: 'period' })
      continue
    }
    const slash = body.indexOf('/')
    if (slash <= 0 || slash === body.length - 1) {
      throw new Error(`토큰 형식이 아니다: ${body}`)
    }
    refs.push({
      kind: 'value',
      indicatorKey: body.slice(0, slash),
      field: body.slice(slash + 1),
    })
  }
  return refs
}

/**
 * 형판 검사 — 글자 부분에 숫자가 없어야 한다.
 *
 * 통과하지 못하면 그 서술은 만들지 않는다. **깨진 인용을 남기는 것보다
 * 서술을 내지 않는 편이 낫다** — 아키텍처 I-2가 세운 것과 같은 태도다.
 */
export function assertNoLiteralNumbers(template: string): void {
  const literal = template.replace(TOKEN, '')
  const digit = literal.match(/\d/)
  if (digit) {
    throw new Error(`서술 형판의 글자 부분에 수치가 있다: ${JSON.stringify(digit[0])}`)
  }
}

/** 비율은 백분율로, 초는 시간 단위로 — 형식은 결정론적이어야 한다. */
export function formatValue(field: string, value: unknown): string {
  if (value === null || value === undefined) throw new Error(`빈 값은 서술에 넣지 않는다: ${field}`)

  if (field.endsWith('rate') && typeof value === 'number') {
    return `${(value * 100).toFixed(1)}%`
  }
  if (field.endsWith('Seconds') && typeof value === 'number') {
    return value >= 86400
      ? `${(value / 86400).toFixed(1)}일`
      : `${(value / 3600).toFixed(1)}시간`
  }
  if (typeof value === 'number') return String(value)
  throw new Error(`서술에 넣을 수 없는 값이다: ${field}`)
}

export type Resolver = {
  /** 그 지표의 계산값. 없으면 undefined. */
  value(indicatorKey: string, field: string): { text: string; computationId: string } | undefined
  periodLabel: string
}

export type Rendered = { text: string; computationIds: string[] }

/**
 * 형판을 채운다.
 *
 * 채우지 못하는 토큰이 하나라도 있으면 **던진다.** 깨진 인용 토큰이 그대로 남은
 * 보고서가 이 시스템이 처음부터 막으려던 결함이다.
 */
export function render(template: string, resolver: Resolver): Rendered {
  assertNoLiteralNumbers(template)

  const ids = new Set<string>()
  const text = template.replace(TOKEN, (_all, body: string) => {
    const key = body.trim()
    if (key === 'period') return resolver.periodLabel

    const slash = key.indexOf('/')
    const indicatorKey = key.slice(0, slash)
    const field = key.slice(slash + 1)
    const resolved = resolver.value(indicatorKey, field)
    if (!resolved) throw new Error(`채우지 못한 토큰: ${key}`)
    ids.add(resolved.computationId)
    return resolved.text
  })

  return { text, computationIds: [...ids].sort() }
}
