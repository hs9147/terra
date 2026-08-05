/**
 * `whitelist/1.1` — society.event/1.0 수신 계약의 허용 필드 전문.
 *
 * 정본은 [1차 답변서 §Q-1] 표 + [2차 답변서 R-1·R-2·R-3] 반영판이다.
 * 별도 사본 파일을 두지 않고 검증기에 직접 구현한다 — 정규화 방식이 정해지기
 * 전에 사본을 만들면 정본과 대조할 수단이 없다(3차 재질의 R3-5).
 *
 * 이 파일은 코어다. 인프라를 import하지 않는다.
 */

export const WHITELIST_VERSION = 'whitelist/1.1'

/** 봉투에 허용되는 키. 이 9개 외에는 거부한다 — CloudEvents 확장 속성을 받지 않는다. */
export const ENVELOPE_KEYS = [
  'specversion',
  'id',
  'source',
  'type',
  'time',
  'subject',
  'datacontenttype',
  'dataschema',
  'data',
] as const

/** 값이 고정된 봉투 필드. */
export const ENVELOPE_FIXED = {
  specversion: '1.0',
  source: 'society',
  datacontenttype: 'application/json',
} as const

/**
 * 알려진 `dataschema` 집합의 기본값.
 *
 * 집합인 이유 — 버전 전환기에는 society가 전환을 끝낼 때까지 구 버전이 계속
 * 도착하므로 복수 값을 허용해야 한다(2차 답변 R-5). 종료는 society가 운영
 * 채널로 알리고, 그때 구 버전을 뺀다.
 *
 * 코어는 환경을 읽지 않는다. 운영 값은 서버가 주입한다.
 */
export const DEFAULT_DATASCHEMAS = ['society.event/1.0'] as const

/** 파티 상태 9종. */
export const PARTY_STATES = [
  'Draft',
  'Recruiting',
  'Contracting',
  'Executing',
  'Delivered',
  'Evaluating',
  'Settling',
  'Completed',
  'Cancelled',
] as const

/**
 * 가명 ID 형식.
 *
 * 계약은 "base32url 26자 고정 길이"라고만 정했고 알파벳이 어느 것인지는
 * 명시되지 않았다 — RFC 4648 base32(`A-Z2-7`)와 ULID/Crockford
 * (`0-9A-HJKMNP-TV-Z`)가 후보다. 둘의 **합집합**인 대문자 영숫자로 둔다.
 *
 * 좁게 잡으면 정상 이벤트를 영구히 잃는다(이벤트는 재생성되지 않는다).
 * 넓게 잡아도 이 검사의 목적 — 실명이 새어 들어오면 걸리는 것 — 은 그대로다:
 * 실명은 26자 대문자 영숫자가 아니다.
 */
export const PID_PATTERN = /^[0-9A-Z]{26}$/

/** roleKey는 파티가 정의하는 값이라 전역 열거가 불가능하다. 형식만 검사한다(2차 답변 R-3). */
export const ROLE_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,31}$/

/** ANS 이름 형식. */
export const AGENT_ID_PATTERN = /^[a-z0-9]+(\.[a-z0-9]+)*$/

/** UUID v7. 멱등 키이자 `time` 정렬의 전제다(결정서 §2). */
export const UUID_V7_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type FieldSpec =
  | { kind: 'pid' }
  | { kind: 'roleKey' }
  | { kind: 'agentId' }
  | { kind: 'state' }
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'int' }
  | { kind: 'number' }
  | { kind: 'bool' }
  | { kind: 'boolOrNull' }
  | { kind: 'numberArray' }
  | { kind: 'string' }

export type EventSpec = {
  /** `subject`가 필수인지 금지인지. "선택"은 없다(2차 답변 R-3). */
  subject: 'required' | 'forbidden'
  /** `data`의 허용 키 전부. 이 밖은 거부하고, 여기 있는 것은 전부 필수다. */
  data: Record<string, FieldSpec>
}

export const EVENT_SPECS: Record<string, EventSpec> = {
  'society.party.transition': {
    subject: 'required',
    data: {
      partyPid: { kind: 'pid' },
      from: { kind: 'state' },
      to: { kind: 'state' },
      roleCount: { kind: 'int' },
      evidenceAttached: { kind: 'bool' },
    },
  },
  'society.party.membership': {
    subject: 'required',
    data: {
      partyPid: { kind: 'pid' },
      participantPid: { kind: 'pid' },
      roleKey: { kind: 'roleKey' },
      action: { kind: 'enum', values: ['joined', 'left'] },
      reason: { kind: 'enum', values: ['selected', 'withdrew', 'expired'] },
    },
  },
  // guildPid는 제거됐다 — 개발 기획서 §4의 어느 지표도 길드로 나누지 않는다(2차 답변 R-2).
  'society.recruitment': {
    subject: 'required',
    data: {
      partyPid: { kind: 'pid' },
      roleKey: { kind: 'roleKey' },
      phase: { kind: 'enum', values: ['posted', 'filled', 'expired'] },
    },
  },
  // 집계 형태다 — evaluatorPid·subjectPid가 없다. 참여자 ID가 아예 오지 않는다(2차 답변 R-1).
  'society.evaluation.completed': {
    subject: 'required',
    data: {
      partyPid: { kind: 'pid' },
      scores: { kind: 'numberArray' },
      evaluatorCount: { kind: 'int' },
      expectedCount: { kind: 'int' },
    },
  },
  // 파티에 속하지 않는 채널에서도 발생하므로 subject가 금지다.
  'society.agent.consult': {
    subject: 'forbidden',
    data: {
      channelKind: { kind: 'enum', values: ['C1', 'C2', 'C3', 'C4'] },
      agentId: { kind: 'agentId' },
      agentVersion: { kind: 'string' },
      adopted: { kind: 'boolOrNull' },
    },
  },
}

export const EVENT_TYPES = Object.keys(EVENT_SPECS)
