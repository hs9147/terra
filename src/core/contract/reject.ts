/**
 * 거부 사유 코드.
 *
 * 업무지시서 T-2의 표가 7종을 정했고, 검증기가 성립하려면 4종이 더 필요하다
 * — 필수 필드 누락·타입 불일치·고정/열거값 불일치·봉투 `id` 형식. 화이트리스트가
 * "허용 목록 밖 거부"만 하고 목록 안의 값을 검사하지 않으면 검증이 아니다.
 *
 * 응답에는 **필드명만** 싣는다. 위반 페이로드에는 정의상 본문·실명이 들어 있으므로
 * 값을 응답이나 로그에 남기면 거부의 목적 자체가 무너진다.
 */
export const REJECT_CODES = [
  'FIELD_NOT_ALLOWED',
  'FIELD_MISSING',
  'FIELD_TYPE',
  'FIELD_VALUE',
  'PID_FORMAT',
  'ROLE_KEY_FORMAT',
  'UNKNOWN_STATE',
  'SUBJECT_RULE',
  'UNKNOWN_DATASCHEMA',
  'ID_FORMAT',
  'ID_HASH_MISMATCH',
] as const

export type RejectCode = (typeof REJECT_CODES)[number]

/** 거부 하나. `field`는 경로이며 값은 담지 않는다. */
export type Rejection = { code: RejectCode; field: string }

/**
 * 심각도 순서 — 앞이 무겁다(5차 답변 R5-5).
 *
 * 대표 코드를 검증 순서로 고르면 **가장 무거운 위반이 가려진다.** 순서는
 * 검증 순서일 뿐 심각도 순이 아니어서, 발신 측이 대표 코드로 분기하면
 * 형식만 고쳐 재전송하고 실명은 그대로 다시 온다.
 *
 * `FIELD_NOT_ALLOWED`가 맨 앞인 이유 — 실명·본문 유입은 **I-2를 깨는 계약
 * 위반**이고 나머지는 형식 오류다. 전자는 발신 측 결함이 개인정보를 흘린
 * 것이므로 가장 먼저 알려져야 한다.
 */
const SEVERITY: readonly RejectCode[] = [
  'FIELD_NOT_ALLOWED',
  'SUBJECT_RULE',
  'ID_HASH_MISMATCH',
  'PID_FORMAT',
  'ROLE_KEY_FORMAT',
  'ID_FORMAT',
  'FIELD_TYPE',
  'FIELD_VALUE',
  'FIELD_MISSING',
  'UNKNOWN_STATE',
  'UNKNOWN_DATASCHEMA',
]

/** 응답의 대표 코드. 전부는 `violations`가 전한다. */
export function representative(rejections: Rejection[]): RejectCode {
  let best: RejectCode = 'FIELD_TYPE'
  let bestRank = Number.POSITIVE_INFINITY
  for (const r of rejections) {
    const rank = SEVERITY.indexOf(r.code)
    if (rank >= 0 && rank < bestRank) {
      bestRank = rank
      best = r.code
    }
  }
  return best
}
