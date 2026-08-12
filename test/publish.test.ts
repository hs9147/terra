import { describe, expect, it } from 'vitest'
import { serialize, whitelistDocument } from '../src/core/contract/publish.js'
import { EVENT_SPECS, WHITELIST_VERSION } from '../src/core/contract/whitelist.js'

/**
 * R6-4 — 정본 파일의 화이트리스트 절.
 *
 * 지켜야 하는 것은 하나다: **이 절이 손으로 유지되는 사본이 아니어야 한다.**
 * `whitelist.ts`에 무엇을 더하든 절에 자동으로 실려야 하고, 실리지 않으면
 * 여기서 걸려야 한다 — 걸리지 않으면 두 곳이 어긋나기 시작한다.
 */
describe('R6-4 화이트리스트 절 생성', () => {
  it('이벤트 종류와 data 허용 키가 하나도 빠지지 않는다', () => {
    const doc = whitelistDocument()
    const events = doc['events'] as typeof EVENT_SPECS

    expect(Object.keys(events).sort()).toEqual(Object.keys(EVENT_SPECS).sort())
    for (const [type, spec] of Object.entries(EVENT_SPECS)) {
      expect(Object.keys(events[type]!.data).sort()).toEqual(Object.keys(spec.data).sort())
      expect(events[type]!.subject).toBe(spec.subject)
    }
  })

  it('버전은 검증기의 값 그대로다', () => {
    expect(whitelistDocument()['whitelistVersion']).toBe(WHITELIST_VERSION)
  })

  it('상태 9종과 전이 그래프는 싣지 않는다 — society 소유다', () => {
    const bytes = serialize(whitelistDocument())
    expect(bytes).not.toContain('Recruiting')
    expect(bytes).not.toContain('ALLOWED_TRANSITIONS')
  })

  it('키 순서가 달라도 같은 바이트가 나온다 — 해시가 흔들리지 않는다', () => {
    const a = serialize({ b: 1, a: { d: 2, c: [3, 1] } })
    const b = serialize({ a: { c: [3, 1], d: 2 }, b: 1 })
    expect(a).toBe(b)
    // 배열 순서는 보존한다 — 뒤섞으면 다른 계약이다.
    expect(a).not.toBe(serialize({ a: { c: [1, 3], d: 2 }, b: 1 }))
  })

  it('줄바꿈으로 끝난다 — 파일 바이트가 해시 대상이다', () => {
    expect(serialize(whitelistDocument()).endsWith('}\n')).toBe(true)
  })
})
