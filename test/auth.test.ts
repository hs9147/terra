import { describe, expect, it } from 'vitest'
import { isAuthorized, loadTokens } from '../src/server/auth.js'
import { agentCard } from '../src/server/agent-card.js'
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

describe('Agent Card', () => {
  const card = agentCard('https://terra.example/')

  it('노출하는 skill은 이벤트 수신 하나다 — 리포트 조회는 T-7', () => {
    expect(card.skills).toHaveLength(1)
    expect(card.skills[0]!.id).toBe('ingest-society-event')
  })

  it('계산·정정을 노출하지 않는다', () => {
    const ids = JSON.stringify(card.skills)
    expect(ids).not.toMatch(/comput|restate|계산|정정/i)
  })

  it('bearer 보안 스킴을 선언한다', () => {
    expect(card.securitySchemes.bearer).toEqual({ type: 'http', scheme: 'bearer' })
  })

  it('ANS 이름을 쓴다', () => {
    expect(card.name).toBe('terra.observer.v1')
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
