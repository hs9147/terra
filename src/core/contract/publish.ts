/**
 * 화이트리스트 절의 기계 판독 바이트 — society 정본 파일에 실릴 몫.
 *
 * **정본 파일은 society `docs/contracts/`에 하나로 나가고, 그중 화이트리스트
 * 절의 바이트는 terra가 생성해 넘긴다**(6차 답변 R6-4). society가 옮겨 적지
 * 않는 이유는 하나다 — **옮겨 적으면 같은 사실이 두 곳에 살고 반드시 어긋난다.**
 *
 * 그래서 이 파일은 `whitelist.ts`를 **읽어서** 낸다. 여기에 손으로 적은 계약
 * 내용이 있으면 이 조치의 뜻이 없어진다.
 *
 * 상태 9종과 전이 그래프는 **싣지 않는다** — 그쪽 정본은 society의
 * `ALLOWED_TRANSITIONS`이고 terra가 가진 것은 사본이다.
 */

import {
  AGENT_ID_PATTERN,
  DEFAULT_DATASCHEMAS,
  ENVELOPE_FIXED,
  ENVELOPE_KEYS,
  EVENT_SPECS,
  PID_PATTERN,
  ROLE_KEY_PATTERN,
  TEST_SCHEMA_SUFFIX,
  UUID_V7_PATTERN,
  WHITELIST_VERSION,
} from './whitelist.js'
import { RFC3339 } from './validate.js'

export function whitelistDocument(): Record<string, unknown> {
  return {
    whitelistVersion: WHITELIST_VERSION,
    owner: 'terra — 수용 계약(받는 쪽)',
    dataschema: {
      known: [...DEFAULT_DATASCHEMAS],
      testSuffix: TEST_SCHEMA_SUFFIX,
      note: '봉투 구조가 바뀔 때만 오른다. data 허용 키 개정은 whitelistVersion을 올린다',
    },
    envelope: {
      allowedKeys: [...ENVELOPE_KEYS],
      fixed: { ...ENVELOPE_FIXED },
      note: '이 밖의 키는 거부한다 — CloudEvents 확장 속성을 받지 않는다',
    },
    fieldKinds: {
      pid: PID_PATTERN.source,
      roleKey: ROLE_KEY_PATTERN.source,
      agentId: AGENT_ID_PATTERN.source,
      timestamp: RFC3339.source,
      id: UUID_V7_PATTERN.source,
      state: 'society 절의 파티 상태 9종',
    },
    events: EVENT_SPECS,
    note: 'data의 허용 키는 전부 필수다. subject는 종류마다 required 또는 forbidden이며 "선택"은 없다',
  }
}

/**
 * 결정론적 바이트.
 *
 * 키를 정렬하는 이유 — `whitelist.ts`에서 키 순서를 바꾸는 것은 의미 변화가
 * 아니므로 **파일 바이트가 흔들리면 안 된다.** 배열 순서는 보존한다.
 */
export function serialize(doc: unknown): string {
  return `${JSON.stringify(sortDeep(doc), null, 2)}\n`
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep)
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )
  return Object.fromEntries(entries.map(([k, v]) => [k, sortDeep(v)]))
}
