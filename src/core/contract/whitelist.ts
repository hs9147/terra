/**
 * `whitelist/1.2` — society 수신 계약의 허용 필드 전문.
 *
 * 정본은 [1차 답변서 §Q-1] 표 + [2차 답변서 R-1·R-2·R-3] 반영판이다.
 * 별도 사본 파일을 두지 않고 검증기에 직접 구현한다 — 정규화 방식이 정해지기
 * 전에 사본을 만들면 정본과 대조할 수단이 없다(3차 재질의 R3-5).
 *
 * 이 파일은 코어다. 인프라를 import하지 않는다.
 */

export const WHITELIST_VERSION = 'whitelist/1.3'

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
 * **`dataschema`와 `whitelist/1.x`는 다른 축이다**(6차 답변 R6-2).
 * `dataschema`는 society의 봉투 계약이고 `whitelist/1.x`는 terra가 받는
 * `data`의 허용 키다. **`consultedAt` 추가는 후자만 올린다** — 봉투 구조가
 * 바뀌지 않았으므로 `society.event/1.0` 그대로다. 3차 답변 R3-1이 *"`dataschema`가
 * 오른다"*고 적은 것은 두 축을 하나로 본 것이고, 6차 답변이 정정했다.
 *
 * **필드 추가마다 올리면 안 되는 이유는 `+test`를 봉투에 둔 이유와 같다** —
 * `dataschema`는 봉투에 남아 영구 보존되는 분류 축이고, 소급 삭제를 하지 않는
 * 저장소에서 분류가 잘게 쪼개지면 되돌릴 수 없다.
 *
 * 집합인 이유 — 버전 전환기에는 society가 전환을 끝낼 때까지 구 버전이 계속
 * 도착하므로 복수 값을 허용해야 한다(2차 답변 R-5). 종료는 society가 운영
 * 채널로 알리고, 그때 구 버전을 뺀다.
 *
 * **테스트 변종은 여기 넣지 않는다** — 대조는 `baseSchema()`로 접미를 뗀 값에
 * 하므로 `…+test` 항목은 영원히 매칭되지 않는 죽은 항목이 된다.
 *
 * 코어는 환경을 읽지 않는다. 운영 값은 서버가 주입한다.
 */
export const DEFAULT_DATASCHEMAS = ['society.event/1.0'] as const

/**
 * 테스트·심사 발신 표시 — 예약 `dataschema` 접미(5차 답변 R5-1).
 *
 * 리허설과 ANS 등록 심사가 실행성 skill을 부르면 그 발신이 `SOURCE`에 남고
 * 지표 입력이 된다. **소급 삭제를 하지 않는 저장소에서는 받은 뒤 정리하는
 * 방식이 존재하지 않으므로 받기 전에 갈라야 한다.**
 *
 * 토큰이 아니라 봉투로 가르는 이유 — **토큰은 90일마다 회전하고 데이터는
 * 영구다.** 분류 근거는 분류 대상과 같은 수명을 가져야 한다. `dataschema`는
 * 봉투에 남아 페이로드 해시와 함께 증적으로 보존된다.
 *
 * CloudEvents `dataschema`는 URI 참조이므로 접미를 붙여도 **봉투 키가 늘지
 * 않는다** — 허용 9개는 그대로다.
 */
export const TEST_SCHEMA_SUFFIX = '+test'

export function isTestSchema(dataschema: unknown): boolean {
  return typeof dataschema === 'string' && dataschema.endsWith(TEST_SCHEMA_SUFFIX)
}

/**
 * 접미를 뗀 계약 버전.
 *
 * 알려진 집합은 **기본 버전만** 담는다 — 테스트 변종까지 설정에 나열하면
 * 버전이 늘 때마다 항목이 배로 늘고, 하나를 빠뜨리면 그 조합만 조용히 거부된다.
 */
export function baseSchema(dataschema: string): string {
  return dataschema.endsWith(TEST_SCHEMA_SUFFIX)
    ? dataschema.slice(0, -TEST_SCHEMA_SUFFIX.length)
    : dataschema
}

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
 * 가명 ID 형식 — **RFC 4648 base32**(`A-Z` `2-7`).
 *
 * 26자인 이유는 ULID여서가 아니라 **16바이트 = 128비트 / 5비트 = 26자**여서다
 * (4차 답변 R4-1). 이름과 길이가 각각 다른 표준을 가리키는 것처럼 보인 것이
 * 혼선의 원인이었다.
 *
 * 회신 전까지는 합집합(`^[0-9A-Z]{26}$`)으로 두었다 — 좁게 잡으면 정상 이벤트를
 * 영구히 잃고(이벤트는 재생성되지 않는다) 좁히는 것은 언제든 가능하기 때문이다.
 * 정본이 확인된 지금이 좁히는 시점이다.
 */
export const PID_PATTERN = /^[A-Z2-7]{26}$/

/**
 * 유효 전이 쌍 — society `src/party.ts`의 `ALLOWED_TRANSITIONS`가 정본이다.
 *
 * **terra는 이것으로 거부하지 않는다.** 의미적 정합은 발행 측 책임이고, 같은
 * 규칙이 두 곳에 살면 개정 시 어긋난다(3차 답변 R3-7). 여기 두는 이유는 둘이다 —
 * **계산이 가정하는 순서를 드러내기 위해서**, 그리고 어긋난 전이가 관측되면
 * 조용히 무시하지 않고 세기 위해서다.
 *
 * `Delivered → Executing`이 **검수 반려**이며 반려율 지표의 유일한 근거다.
 */
export const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  Draft: ['Recruiting', 'Cancelled'],
  Recruiting: ['Contracting', 'Cancelled'],
  Contracting: ['Executing'],
  Executing: ['Delivered'],
  Delivered: ['Evaluating', 'Executing'],
  Evaluating: ['Settling'],
  Settling: ['Completed'],
  Completed: [],
  Cancelled: [],
}

export function isAllowedTransition(from: unknown, to: unknown): boolean {
  if (typeof from !== 'string' || typeof to !== 'string') return false
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to)
}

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
  | { kind: 'timestamp' }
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
  // `enrolled`가 whitelist/1.3에서 들어왔다(IR-3 T③). 솔로 파티의 역할은
  // **선발되지 않았다** — 사람이 등록되면서 함께 선 것이므로 `selected`가
  // 사실이 아니다. society가 지어내 보내지 않고 발신을 보류한 판단이 옳았다.
  //
  // 낱말이 `registered`가 아닌 이유 — 그 낱말은 ANS `tier`(등재 등급)와
  // D-5의 `work.registered`에 이미 있다. **셋째 뜻을 얹으면 어느 뜻인지가
  // 문맥에 딸린다.** 뜻은 society 요청 그대로 "등록"이고 낱말만 비켰다.
  //
  // **`enrolled`는 참여로 세지 않는다** — `isParticipation()` 참조(indicators.ts).
  'society.party.membership': {
    subject: 'required',
    data: {
      partyPid: { kind: 'pid' },
      participantPid: { kind: 'pid' },
      roleKey: { kind: 'roleKey' },
      action: { kind: 'enum', values: ['joined', 'left'] },
      reason: { kind: 'enum', values: ['selected', 'enrolled', 'withdrew', 'expired'] },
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
  //
  // `consultedAt`이 whitelist/1.2에서 들어왔다(3차 답변 R3-1). 봉투 `time`은
  // **판정 시점**이라 C1은 72시간 밀려 있고, 자문이 실제로 언제 일어났는지는
  // 이 필드에만 있다 -- 이용률의 시간축이 여기서 나온다.
  'society.agent.consult': {
    subject: 'forbidden',
    data: {
      channelKind: { kind: 'enum', values: ['C1', 'C2', 'C3', 'C4'] },
      agentId: { kind: 'agentId' },
      agentVersion: { kind: 'string' },
      adopted: { kind: 'boolOrNull' },
      consultedAt: { kind: 'timestamp' },
    },
  },
}

export const EVENT_TYPES = Object.keys(EVENT_SPECS)
