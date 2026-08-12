import { describe, expect, it } from 'vitest'
import { normalize, validate } from '../src/core/contract/validate.js'
import { canonical, payloadHash } from '../src/core/contract/hash.js'
import { NORMAL, VIOLATIONS, normalAll, stripUndefined } from './fixtures.js'

describe('화이트리스트 검증 — 정상분', () => {
  it('5종이 모두 통과한다', () => {
    for (const e of normalAll()) {
      const verdict = validate(e)
      expect(verdict.ok, `${e['type']}: ${JSON.stringify(verdict)}`).toBe(true)
    }
  })
})

describe('화이트리스트 검증 — 위반분', () => {
  for (const v of VIOLATIONS) {
    it(`${v.name} → ${v.code}`, () => {
      const verdict = validate(v.build())
      expect(verdict.ok).toBe(false)
      if (verdict.ok) return
      expect(verdict.rejections.map((r) => r.code)).toContain(v.code)
    })
  }

  it('거부 결과에 값이 담기지 않는다', () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'
    const verdict = validate(e)
    expect(verdict.ok).toBe(false)
    // 위반 페이로드에는 정의상 본문·실명이 들어 있다. 필드명만 나가야 한다.
    expect(JSON.stringify(verdict)).not.toContain('홍길동')
    if (!verdict.ok) expect(verdict.rejections[0]!.field).toBe('data.realName')
  })
})

describe('가명 ID 알파벳 — RFC 4648 (R4-1)', () => {
  it('0·1·8·9가 든 ULID 형식은 거부된다 — base32 알파벳에 없다', () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['participantPid'] = '01J8ZQK3M4N5P6R7S8T9V0W1Y4'
    const verdict = validate(e)
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.rejections.map((r) => r.code)).toContain('PID_FORMAT')
  })
})

describe('whitelist/1.2 — consultedAt (IR-2 T①)', () => {
  it('자문 봉투에 consultedAt이 실려 통과한다', () => {
    expect(validate(stripUndefined(NORMAL.consult())).ok).toBe(true)
  })

  it('consultedAt이 없으면 거부된다 — 자문의 시간축이 이 필드에만 있다', () => {
    const e = stripUndefined(NORMAL.consult())
    delete (e['data'] as Record<string, unknown>)['consultedAt']
    const verdict = validate(e)
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) {
      expect(verdict.rejections).toContainEqual({ code: 'FIELD_MISSING', field: 'data.consultedAt' })
    }
  })

  it('consultedAt이 RFC3339가 아니면 거부된다', () => {
    const e = stripUndefined(NORMAL.consult())
    ;(e['data'] as Record<string, unknown>)['consultedAt'] = '2026-08-02'
    expect(validate(e).ok).toBe(false)
  })
})

describe('유효 전이 쌍 — terra는 거부하지 않는다 (R3-7)', () => {
  it('불가능한 전이도 화이트리스트를 통과한다 — 의미적 정합은 발행 측 책임이다', () => {
    const e = NORMAL.transition()
    ;(e['data'] as Record<string, unknown>)['from'] = 'Draft'
    ;(e['data'] as Record<string, unknown>)['to'] = 'Settling'
    // 거부하지 않는다. 세는 것은 system.unexpected_transition이 한다.
    expect(validate(e).ok).toBe(true)
  })
})

describe('whitelist/1.3 — 등록 편성 (IR-3 T③)', () => {
  it('reason=enrolled가 통과한다', () => {
    expect(validate(NORMAL.enrolled()).ok).toBe(true)
  })

  it('열거 밖 값은 여전히 떨어진다 — 열거를 연 것이지 검사를 푼 것이 아니다', () => {
    const e = NORMAL.enrolled()
    ;(e['data'] as Record<string, unknown>)['reason'] = 'registered'
    const verdict = validate(e)
    expect(verdict.ok).toBe(false)
    if (!verdict.ok) expect(verdict.rejections[0]!.code).toBe('FIELD_VALUE')
  })
})

describe('알려진 dataschema 집합', () => {
  it('전환기에는 복수 값을 허용한다', () => {
    const old = { ...NORMAL.transition(), dataschema: 'society.event/1.0' }
    const next = { ...NORMAL.transition(), dataschema: 'society.event/1.1' }
    const opts = { knownDataschemas: ['society.event/1.0', 'society.event/1.1'] }
    expect(validate(old, opts).ok).toBe(true)
    expect(validate(next, opts).ok).toBe(true)
  })

  it('집합 밖은 무시하지 않고 거부한다', () => {
    const verdict = validate({ ...NORMAL.transition(), dataschema: 'society.event/9.9' })
    expect(verdict.ok).toBe(false)
  })

  it('테스트 접미는 떼고 본다 — 분류이지 다른 계약이 아니다', () => {
    expect(validate({ ...NORMAL.transition(), dataschema: 'society.event/1.0+test' }).ok).toBe(true)
    expect(validate({ ...NORMAL.transition(), dataschema: 'society.event/9.9+test' }).ok).toBe(false)
  })
})

describe('정규화', () => {
  it('scores를 정렬한다 — 순서 무작위는 검증할 수 없으므로 순서를 없앤다', () => {
    const verdict = validate(NORMAL.evaluation())
    expect(verdict.ok).toBe(true)
    if (!verdict.ok) return
    expect(normalize(verdict.envelope)['scores']).toEqual([3, 4, 5])
  })

  it('해시는 정규화 전 값으로 계산한다 — 증적은 도착한 것을 가리켜야 한다', () => {
    const e = NORMAL.evaluation()
    const before = payloadHash(e['data'])
    const verdict = validate(e)
    expect(verdict.ok).toBe(true)
    if (!verdict.ok) return
    const sorted = normalize(verdict.envelope)
    expect(payloadHash(sorted)).not.toBe(before)
    expect(payloadHash(e['data'])).toBe(before)
  })
})

describe('정규 직렬화', () => {
  it('키 순서가 달라도 같은 해시다', () => {
    expect(canonical({ a: 1, b: 2 })).toBe(canonical({ b: 2, a: 1 }))
  })

  it('배열 순서는 보존한다', () => {
    expect(canonical([1, 2])).not.toBe(canonical([2, 1]))
  })
})

describe('consult 픽스처', () => {
  it('subject 키 자체가 없다', () => {
    expect('subject' in stripUndefined(NORMAL.consult())).toBe(false)
  })
})
