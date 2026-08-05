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
