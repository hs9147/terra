import {
  AGENT_ID_PATTERN,
  DEFAULT_DATASCHEMAS,
  ENVELOPE_FIXED,
  ENVELOPE_KEYS,
  EVENT_SPECS,
  PARTY_STATES,
  PID_PATTERN,
  ROLE_KEY_PATTERN,
  UUID_V7_PATTERN,
  baseSchema,
  type FieldSpec,
} from './whitelist.js'
import type { Rejection } from './reject.js'

export type Envelope = {
  specversion: string
  id: string
  source: string
  type: string
  time: string
  subject?: string
  datacontenttype: string
  dataschema: string
  data: Record<string, unknown>
}

export type ValidationResult =
  | { ok: true; envelope: Envelope }
  | { ok: false; rejections: Rejection[] }

export const RFC3339 =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

/**
 * 화이트리스트 검증.
 *
 * 금지 목록이 아니라 허용 목록이다 — 예상하지 못한 필드가 통과하면
 * "A2A는 페이로드 내용을 검사하지 않는다"에 대한 방어가 없어진다.
 * 저장 전에 판정하며, 위반 값은 결과에 담지 않는다.
 */
export function validate(
  input: unknown,
  opts: { knownDataschemas?: readonly string[] } = {},
): ValidationResult {
  const knownDataschemas = opts.knownDataschemas ?? DEFAULT_DATASCHEMAS
  const rejections: Rejection[] = []

  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, rejections: [{ code: 'FIELD_TYPE', field: '' }] }
  }
  const env = input as Record<string, unknown>

  for (const key of Object.keys(env)) {
    if (!(ENVELOPE_KEYS as readonly string[]).includes(key)) {
      rejections.push({ code: 'FIELD_NOT_ALLOWED', field: key })
    }
  }

  for (const key of ENVELOPE_KEYS) {
    if (key === 'subject') continue // type별 규칙으로 따로 본다
    if (env[key] === undefined) rejections.push({ code: 'FIELD_MISSING', field: key })
  }

  for (const [key, expected] of Object.entries(ENVELOPE_FIXED)) {
    if (env[key] !== undefined && env[key] !== expected) {
      rejections.push({ code: 'FIELD_VALUE', field: key })
    }
  }

  if (typeof env['id'] === 'string' && !UUID_V7_PATTERN.test(env['id'])) {
    rejections.push({ code: 'ID_FORMAT', field: 'id' })
  }

  if (typeof env['time'] === 'string' && !RFC3339.test(env['time'])) {
    rejections.push({ code: 'FIELD_VALUE', field: 'time' })
  }

  // 모르는 dataschema는 무시하지 않고 거부한다 — 버전 게이트다.
  // 테스트 접미는 떼고 본다 -- 분류이지 다른 계약이 아니다.
  if (
    env['dataschema'] !== undefined &&
    !knownDataschemas.includes(baseSchema(String(env['dataschema'])))
  ) {
    rejections.push({ code: 'UNKNOWN_DATASCHEMA', field: 'dataschema' })
  }

  const spec = typeof env['type'] === 'string' ? EVENT_SPECS[env['type']] : undefined
  if (!spec) {
    rejections.push({ code: 'FIELD_VALUE', field: 'type' })
    return { ok: false, rejections }
  }

  const hasSubject = env['subject'] !== undefined
  if (spec.subject === 'required' && !hasSubject) {
    rejections.push({ code: 'SUBJECT_RULE', field: 'subject' })
  } else if (spec.subject === 'forbidden' && hasSubject) {
    rejections.push({ code: 'SUBJECT_RULE', field: 'subject' })
  } else if (hasSubject && !PID_PATTERN.test(String(env['subject']))) {
    rejections.push({ code: 'PID_FORMAT', field: 'subject' })
  }

  const data = env['data']
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    rejections.push({ code: 'FIELD_TYPE', field: 'data' })
    return { ok: false, rejections }
  }
  const payload = data as Record<string, unknown>

  for (const key of Object.keys(payload)) {
    if (!(key in spec.data)) rejections.push({ code: 'FIELD_NOT_ALLOWED', field: `data.${key}` })
  }
  for (const [key, fieldSpec] of Object.entries(spec.data)) {
    if (payload[key] === undefined) {
      rejections.push({ code: 'FIELD_MISSING', field: `data.${key}` })
      continue
    }
    const bad = checkField(payload[key], fieldSpec)
    if (bad) rejections.push({ code: bad, field: `data.${key}` })
  }

  if (rejections.length > 0) return { ok: false, rejections }
  return { ok: true, envelope: env as unknown as Envelope }
}

function checkField(value: unknown, spec: FieldSpec): Rejection['code'] | null {
  switch (spec.kind) {
    case 'pid':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return PID_PATTERN.test(value) ? null : 'PID_FORMAT'
    case 'roleKey':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return ROLE_KEY_PATTERN.test(value) ? null : 'ROLE_KEY_FORMAT'
    case 'agentId':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return AGENT_ID_PATTERN.test(value) ? null : 'FIELD_VALUE'
    case 'state':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return (PARTY_STATES as readonly string[]).includes(value) ? null : 'UNKNOWN_STATE'
    case 'enum':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return spec.values.includes(value) ? null : 'FIELD_VALUE'
    case 'int':
      return Number.isInteger(value) ? null : 'FIELD_TYPE'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : 'FIELD_TYPE'
    case 'bool':
      return typeof value === 'boolean' ? null : 'FIELD_TYPE'
    case 'boolOrNull':
      return typeof value === 'boolean' || value === null ? null : 'FIELD_TYPE'
    case 'numberArray':
      return Array.isArray(value) && value.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? null
        : 'FIELD_TYPE'
    case 'timestamp':
      if (typeof value !== 'string') return 'FIELD_TYPE'
      return RFC3339.test(value) ? null : 'FIELD_VALUE'
    case 'string':
      return typeof value === 'string' ? null : 'FIELD_TYPE'
  }
}

/**
 * 저장용 정규화.
 *
 * `scores`의 순서 무작위는 계약일 뿐 terra가 검증할 수 없다 — 정렬해 버리면
 * 순서 정보가 아예 없어지므로 검증할 필요도 없어진다(업무지시서 T-2).
 * 해시는 정규화 **전** 값으로 계산한다(hash.ts 참조).
 */
export function normalize(envelope: Envelope): Record<string, unknown> {
  const data = { ...envelope.data }
  if (Array.isArray(data['scores'])) {
    data['scores'] = [...(data['scores'] as number[])].sort((a, b) => a - b)
  }
  return data
}
