import { describe, expect, it } from 'vitest'
import { isAuthorized, loadTokens } from '../src/server/auth.js'
import { agentCard, INGEST_SKILL } from '../src/server/agent-card.js'
import { extractEnvelope } from '../src/server/ingest.js'
import { NORMAL } from './fixtures.js'

describe('T-2-④ 발신자 인증', () => {
  const tokens = ['tok-current', 'tok-next']

  it('유효한 토큰을 통과시킨다', () => {
    expect(isAuthorized('Bearer tok-current', tokens)).toBe(true)
  })

  it('회전 중첩 구간에는 두 토큰이 모두 유효하다', () => {
    expect(isAuthorized('Bearer tok-next', tokens)).toBe(true)
  })

  it('없거나 틀린 토큰을 거부한다', () => {
    expect(isAuthorized(undefined, tokens)).toBe(false)
    expect(isAuthorized('Bearer nope', tokens)).toBe(false)
    expect(isAuthorized('tok-current', tokens)).toBe(false)
  })

  it('토큰이 설정되지 않았으면 개방이 아니라 차단이다', () => {
    expect(isAuthorized('Bearer anything', [])).toBe(false)
  })

  it('환경에서 쉼표로 나눠 읽는다', () => {
    expect(loadTokens({ TERRA_INGEST_TOKENS: ' a , b ,' } as NodeJS.ProcessEnv)).toEqual(['a', 'b'])
    expect(loadTokens({} as NodeJS.ProcessEnv)).toEqual([])
  })
})

describe('Agent Card — 자가 점검 V1~V6', () => {
  const card = agentCard('https://terra.example')

  // 규격의 verify-agent-card.sh를 내려받아 실행하는 대신 같은 확인을 테스트로 둔다 —
  // 원격 스크립트를 받아 실행하지 않아도 되고, 카드가 바뀌면 여기서 걸린다.

  it('V1 — 유효한 JSON이고 인증 없이 읽힌다', () => {
    expect(() => JSON.parse(JSON.stringify(card))).not.toThrow()
    // 인증 없이 200인지는 서버 테스트가 본다.
  })

  it('V2 — 모든 skill이 chofam:kind/*를 정확히 하나 갖는다', () => {
    for (const skill of card.skills) {
      const kinds = skill.tags.filter((t) => t.startsWith('chofam:kind/'))
      expect(kinds, skill.id).toHaveLength(1)
    }
  })

  it('V3 — 계산·정정이 노출되지 않는다', () => {
    expect(JSON.stringify(card.skills)).not.toMatch(/comput|restate|계산|정정/i)
    expect(card.skills.map((s) => s.id)).toEqual(['event-ingest'])
  })

  it('V4 — action skill이 chofam:effect/*를 갖고 전용 스킴이 선다', () => {
    const action = card.skills.filter((s) => s.tags.includes('chofam:kind/action'))
    expect(action).toHaveLength(1)
    expect(action[0]!.tags.some((t) => t.startsWith('chofam:effect/'))).toBe(true)
    expect(card.securitySchemes['actionBearer']).toBeDefined()
  })

  it('V5 — 확장이 ANS 이름을 담는다', () => {
    const ext = card.capabilities.extensions[0]!
    expect(ext.uri).toBe('https://cho-fam.web.app/ans/v1')
    expect(ext.params.name).toBe('terra.observer.v1')
  })

  it('V6 — securitySchemes가 선언된다', () => {
    expect(Object.keys(card.securitySchemes).length).toBeGreaterThan(0)
    expect(card.security).toEqual([{ actionBearer: [] }])
  })
})

describe('Agent Card — 규격 적용', () => {
  const card = agentCard('https://terra.example')

  it('A2A는 v1.0.1이다 — 0.3.0이 아니다', () => {
    expect(card.protocolVersion).toBe('1.0.1')
  })

  it('전송은 supportedInterfaces로 선언한다 — preferredTransport가 아니다', () => {
    expect(card.supportedInterfaces).toEqual([
      { url: 'https://terra.example/a2a', protocolBinding: 'JSONRPC' },
    ])
    expect(card).not.toHaveProperty('preferredTransport')
  })

  it('url은 오리진이 아니라 A2A endpoint다', () => {
    expect(card.url).toBe('https://terra.example/a2a')
    expect(agentCard('https://terra.example/').url).toBe('https://terra.example/a2a')
  })

  it('ANS 이름은 name이 아니라 확장에 담긴다', () => {
    expect(card.name).toBe('Terra Observer')
    expect(card.capabilities.extensions[0]!.params.name).toBe('terra.observer.v1')
  })

  it('카드가 거부를 알린다 — society가 화이트리스트 거부를 예상할 수 있어야 한다', () => {
    expect(card.skills[0]!.description).toContain('계약 위반은 저장 전에 거부한다')
  })

  it('T-2에는 인입 스킴 하나다 — 나눌 조회 경로가 아직 없다', () => {
    expect(Object.keys(card.securitySchemes)).toEqual(['actionBearer'])
  })

  it('조회 skill이 붙으면 스킴이 둘로 나뉜다 (E3)', () => {
    const withQuery = agentCard('https://terra.example', [
      INGEST_SKILL,
      { id: 'report-read', name: '리포트 조회', description: '산출된 리포트를 돌려준다.', tags: ['chofam:kind/query'] },
    ])
    expect(Object.keys(withQuery.securitySchemes).sort()).toEqual(['actionBearer', 'serviceBearer'])
    // 조회 토큰이 기본이 되고, 인입은 별도 스킴을 요구한다.
    expect(withQuery.security).toEqual([{ serviceBearer: [] }])
  })
})

describe('A2A DataPart 추출', () => {
  it('DataPart에서 봉투를 꺼낸다', () => {
    const envelope = NORMAL.transition()
    const params = {
      message: {
        role: 'user',
        messageId: 'm1',
        parts: [{ kind: 'text', text: '이벤트' }, { kind: 'data', data: envelope }],
      },
    }
    expect(extractEnvelope(params)).toEqual(envelope)
  })

  it('DataPart가 없으면 undefined다', () => {
    expect(extractEnvelope({ message: { parts: [{ kind: 'text', text: 'x' }] } })).toBeUndefined()
    expect(extractEnvelope({})).toBeUndefined()
    expect(extractEnvelope(null)).toBeUndefined()
  })
})
