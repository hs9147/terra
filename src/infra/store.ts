import { representative, type Rejection } from '../core/contract/reject.js'
import { db, type Db } from './db.js'

export type StoredEnvelope = {
  eventId: string
  publisher: string
  contentHash: string
  occurredAt: string
  /** 봉투에 실려 온 값 그대로 — 출처 증적이다. */
  dataschema: string
  /** 테스트·심사 발신이면 저장하되 계산 입력에서 뺀다(5차 답변 R5-1). */
  isTest: boolean
  metric: string
  value: Record<string, unknown>
  partyPid: string | null
  participantPid: string | null
}

export type IngestOutcome =
  | { kind: 'stored'; sourceId: string }
  | { kind: 'duplicate'; sourceId: string }
  | { kind: 'hash_mismatch'; sourceId: string }

/**
 * 봉투 하나를 SOURCE + OBSERVATION으로 저장한다.
 *
 * 멱등은 `source.event_id` UNIQUE가 강제한다. 같은 `id`가 다시 오면
 * 페이로드 해시를 비교한다 — 같으면 재전송이므로 버리고, **다르면 버리지 않고
 * 알린다.** 봉투 `id`가 페이로드 불변 참조라는 전제가 깨진 것이므로 조용한
 * 드롭은 society가 자기 결함을 모르게 만든다(3차 재질의 R3-2).
 */
export async function storeEnvelope(e: StoredEnvelope, pool: Db = db()): Promise<IngestOutcome> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO source (kind, publisher, event_id, content_hash, occurred_at, dataschema, is_test)
       VALUES ('federation_event', $1, $2, $3, $4, $5, $6)
       ON CONFLICT ON CONSTRAINT source_event_id_key DO NOTHING
       RETURNING id`,
      [e.publisher, e.eventId, e.contentHash, e.occurredAt, e.dataschema, e.isTest],
    )

    if (inserted.rows.length === 0) {
      const existing = await client.query<{ id: string; content_hash: string }>(
        'SELECT id, content_hash FROM source WHERE event_id = $1',
        [e.eventId],
      )
      const row = existing.rows[0]!
      await client.query('COMMIT')
      return row.content_hash === e.contentHash
        ? { kind: 'duplicate', sourceId: row.id }
        : { kind: 'hash_mismatch', sourceId: row.id }
    }

    const sourceId = inserted.rows[0]!.id
    await client.query(
      `INSERT INTO observation (source_id, metric, occurred_at, value, party_pid, participant_pid)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [sourceId, e.metric, e.occurredAt, JSON.stringify(e.value), e.partyPid, e.participantPid],
    )

    await client.query('COMMIT')
    return { kind: 'stored', sourceId }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

/** 거부 기록. 봉투 메타와 사유 코드·필드명만 남기고 페이로드는 남기지 않는다. */
export async function recordRejection(
  meta: {
    envelopeId: string | null
    source: string | null
    time: string | null
    dataschema: string | null
    isTest: boolean
  },
  rejections: Rejection[],
  pool: Db = db(),
): Promise<void> {
  // 대표 코드는 심각도 순으로 고른다 -- 검증 순서로 고르면 가장 무거운 위반이
  // 가려진다(5차 답변 R5-5).
  const code = representative(rejections)
  const fields = rejections.map((r) => r.field).filter(Boolean)
  await pool.query(
    `INSERT INTO rejection (envelope_id, envelope_source, envelope_time, code, fields, dataschema, is_test)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [meta.envelopeId, meta.source, meta.time, code, fields, meta.dataschema, meta.isTest],
  )
}
