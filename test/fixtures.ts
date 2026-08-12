/**
 * 계약 적합성 픽스처 — `whitelist/1.3` 기준.
 *
 * society가 S-4 구현 직후 테스트를 발신하기로 했으므로(2차 답변 R-9) 이것이
 * 완료 판정의 정본은 아니다. 그때까지 terra가 자체 검증하는 근거이고,
 * 발신이 시작되면 두 결과를 대조한다.
 */

// RFC 4648 base32(`A-Z` `2-7`) 26자. 0·1·8·9는 알파벳에 없다(4차 답변 R4-1).
const PID = {
  party: 'PARTYAAAA234567BCDEFGHJKLM',
  party2: 'PARTYBBBB234567BCDEFGHJKLM',
  participant: 'MEMBERAAA234567BCDEFGHJKLM',
} as const

let seq = 0
/** UUID v7 형태의 봉투 id. 실제 v7 생성기가 아니라 형식만 맞춘 값이다. */
export function envelopeId(): string {
  seq += 1
  const hex = seq.toString(16).padStart(12, '0')
  return `0192a1b2-c3d4-7e5f-8a9b-${hex}`
}

type Overrides = Record<string, unknown>

function envelope(type: string, data: Overrides, extra: Overrides = {}) {
  const base: Record<string, unknown> = {
    specversion: '1.0',
    id: envelopeId(),
    source: 'society',
    type,
    time: '2026-08-05T09:00:00Z',
    subject: PID.party,
    datacontenttype: 'application/json',
    dataschema: 'society.event/1.0',
    data,
  }
  return { ...base, ...extra }
}

/** 정상 5종 각 1건. */
export const NORMAL = {
  transition: () =>
    envelope('society.party.transition', {
      partyPid: PID.party,
      from: 'Recruiting',
      to: 'Contracting',
      roleCount: 3,
      evidenceAttached: false,
    }),

  membership: () =>
    envelope('society.party.membership', {
      partyPid: PID.party,
      participantPid: PID.participant,
      roleKey: 'illustration',
      action: 'joined',
      reason: 'selected',
    }),

  // whitelist/1.3 -- 솔로 파티의 등록 편성. 선발이 아니다(IR-3 T③).
  enrolled: () =>
    envelope('society.party.membership', {
      partyPid: PID.party2,
      participantPid: PID.participant,
      roleKey: 'illustration',
      action: 'joined',
      reason: 'enrolled',
    }),

  recruitment: () =>
    envelope('society.recruitment', {
      partyPid: PID.party,
      roleKey: 'illustration',
      phase: 'posted',
    }),

  evaluation: () =>
    envelope('society.evaluation.completed', {
      partyPid: PID.party,
      scores: [5, 3, 4],
      evaluatorCount: 3,
      expectedCount: 4,
    }),

  // subject가 금지다 -- 파티에 속하지 않는 채널에서도 발생한다.
  consult: () =>
    envelope(
      'society.agent.consult',
      {
        channelKind: 'C1',
        agentId: 'mentor.tutor.v1',
        agentVersion: '1.4.0',
        adopted: true,
        // whitelist/1.2 -- 봉투 time은 판정 시점이고 자문 시각은 여기 있다.
        consultedAt: '2026-08-02T09:00:00Z',
      },
      { subject: undefined },
    ),
} as const

/** 테스트·심사 발신 — 예약 dataschema 접미로 구분된다(5차 답변 R5-1). */
export function testSend() {
  return { ...NORMAL.transition(), dataschema: 'society.event/1.0+test' }
}

export function normalAll() {
  return [
    NORMAL.transition(),
    NORMAL.membership(),
    NORMAL.recruitment(),
    NORMAL.evaluation(),
    stripUndefined(NORMAL.consult()),
  ]
}

export function stripUndefined(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
}

/** 위반 케이스. 각 항목이 어느 사유 코드로 걸려야 하는지를 함께 적는다. */
export const VIOLATIONS: Array<{ name: string; code: string; build: () => Record<string, unknown> }> = [
  {
    name: '메시지 본문이 실린 경우 — 허용 목록 밖',
    code: 'FIELD_NOT_ALLOWED',
    build: () => {
      const e = NORMAL.membership()
      ;(e['data'] as Overrides)['messageBody'] = '안녕하세요 저는'
      return e
    },
  },
  {
    name: '실명이 실린 경우 — 허용 목록 밖',
    code: 'FIELD_NOT_ALLOWED',
    build: () => {
      const e = NORMAL.membership()
      ;(e['data'] as Overrides)['realName'] = '홍길동'
      return e
    },
  },
  {
    name: '실명이 가명 자리에 온 경우 — 형식 불일치',
    code: 'PID_FORMAT',
    build: () => {
      const e = NORMAL.membership()
      ;(e['data'] as Overrides)['participantPid'] = 'hong gil dong'
      return e
    },
  },
  {
    name: '모르는 dataschema',
    code: 'UNKNOWN_DATASCHEMA',
    build: () => ({ ...NORMAL.transition(), dataschema: 'society.event/9.9' }),
  },
  {
    name: 'CloudEvents 확장 속성',
    code: 'FIELD_NOT_ALLOWED',
    build: () => ({ ...NORMAL.transition(), traceparent: '00-abc-def-01' }),
  },
  {
    name: '파티 상태 열거 밖',
    code: 'UNKNOWN_STATE',
    build: () => {
      const e = NORMAL.transition()
      ;(e['data'] as Overrides)['to'] = 'Archived'
      return e
    },
  },
  {
    name: 'roleKey 형식 불일치',
    code: 'ROLE_KEY_FORMAT',
    build: () => {
      const e = NORMAL.recruitment()
      ;(e['data'] as Overrides)['roleKey'] = 'Illustration Lead'
      return e
    },
  },
  {
    name: 'subject 필수인데 없음',
    code: 'SUBJECT_RULE',
    build: () => stripUndefined({ ...NORMAL.transition(), subject: undefined }),
  },
  {
    name: 'subject 금지인데 있음',
    code: 'SUBJECT_RULE',
    build: () => ({ ...stripUndefined(NORMAL.consult()), subject: PID.party }),
  },
  {
    name: '봉투 id가 UUID v7이 아님',
    code: 'ID_FORMAT',
    build: () => ({ ...NORMAL.transition(), id: '0192a1b2-c3d4-4e5f-8a9b-000000000001' }),
  },
  {
    name: '필수 필드 누락',
    code: 'FIELD_MISSING',
    build: () => {
      const e = NORMAL.transition()
      delete (e['data'] as Overrides)['roleCount']
      return e
    },
  },
  {
    name: '타입 불일치',
    code: 'FIELD_TYPE',
    build: () => {
      const e = NORMAL.transition()
      ;(e['data'] as Overrides)['roleCount'] = '3'
      return e
    },
  },
  {
    name: '열거값 밖',
    code: 'FIELD_VALUE',
    build: () => {
      const e = NORMAL.membership()
      ;(e['data'] as Overrides)['action'] = 'kicked'
      return e
    },
  },
  {
    name: '고정값 불일치',
    code: 'FIELD_VALUE',
    build: () => ({ ...NORMAL.transition(), source: 'someone-else' }),
  },
]

export { PID }
