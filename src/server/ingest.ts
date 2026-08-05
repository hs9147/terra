import { payloadHash } from '../core/contract/hash.js'
import type { Rejection } from '../core/contract/reject.js'
import { normalize, validate } from '../core/contract/validate.js'
import { recordRejection, storeEnvelope } from '../infra/store.js'
import type { Db } from '../infra/db.js'

/** 영구 거부. 재시도해도 결과가 같으므로 society Outbox는 영구 실패 큐로 보낸다. */
export const CONTRACT_VIOLATION = -32001
export const UNAUTHENTICATED = -32002

export type JsonRpcError = {
  code: number
  message: string
  data: { envelopeId: string | null; fields: string[] }
}

export type IngestResult =
  | { ok: true; result: { status: 'stored' | 'duplicate'; sourceId: string } }
  | { ok: false; error: JsonRpcError }

/** A2A 메시지의 DataPart에서 봉투를 꺼낸다(결정서 §7.1). */
export function extractEnvelope(params: unknown): unknown {
  if (params === null || typeof params !== 'object') return undefined
  const message = (params as Record<string, unknown>)['message']
  if (message === null || typeof message !== 'object') return undefined
  const parts = (message as Record<string, unknown>)['parts']
  if (!Array.isArray(parts)) return undefined
  for (const part of parts) {
    if (part && typeof part === 'object' && (part as Record<string, unknown>)['kind'] === 'data') {
      return (part as Record<string, unknown>)['data']
    }
  }
  return undefined
}

/**
 * 수신 처리 — 검증하고, 통과분만 저장한다.
 *
 * 거부는 저장 전에 일어난다. 받아서 지우는 것이 아니다.
 * 응답과 기록에는 **필드명만** 싣고 값은 싣지 않는다 — 위반 페이로드에는
 * 정의상 본문·실명이 들어 있다.
 */
export async function ingest(
  raw: unknown,
  opts: { knownDataschemas?: readonly string[]; pool?: Db } = {},
): Promise<IngestResult> {
  const meta = envelopeMeta(raw)
  const validateOpts = opts.knownDataschemas ? { knownDataschemas: opts.knownDataschemas } : {}
  const verdict = validate(raw, validateOpts)

  if (!verdict.ok) {
    return reject(meta, verdict.rejections, opts.pool)
  }

  const env = verdict.envelope
  // 해시는 정규화 전 값으로 계산한다 -- 출처 증적은 도착한 것을 가리켜야 한다.
  const contentHash = payloadHash(env.data)
  const value = normalize(env)

  const outcome = await storeEnvelope(
    {
      eventId: env.id,
      publisher: env.source,
      contentHash,
      occurredAt: env.time,
      metric: env.type,
      value,
      partyPid: typeof env.data['partyPid'] === 'string' ? env.data['partyPid'] : null,
      participantPid:
        typeof env.data['participantPid'] === 'string' ? env.data['participantPid'] : null,
    },
    opts.pool,
  )

  if (outcome.kind === 'hash_mismatch') {
    return reject(meta, [{ code: 'ID_HASH_MISMATCH', field: 'id' }], opts.pool)
  }
  return { ok: true, result: { status: outcome.kind, sourceId: outcome.sourceId } }
}

async function reject(
  meta: { envelopeId: string | null; source: string | null; time: string | null },
  rejections: Rejection[],
  pool: Db | undefined,
): Promise<IngestResult> {
  await recordRejection(meta, rejections, pool)
  return {
    ok: false,
    error: {
      code: CONTRACT_VIOLATION,
      message: rejections[0]?.code ?? 'FIELD_TYPE',
      data: { envelopeId: meta.envelopeId, fields: rejections.map((r) => r.field) },
    },
  }
}

/** 거부 기록에 남길 봉투 메타. 검증을 통과하지 못한 값도 있으므로 형식을 확인해 담는다. */
function envelopeMeta(raw: unknown): {
  envelopeId: string | null
  source: string | null
  time: string | null
} {
  const e = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const time = typeof e['time'] === 'string' && !Number.isNaN(Date.parse(e['time'])) ? e['time'] : null
  return {
    envelopeId: typeof e['id'] === 'string' ? e['id'] : null,
    source: typeof e['source'] === 'string' ? e['source'] : null,
    time,
  }
}
