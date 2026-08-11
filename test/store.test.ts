import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { storeEnvelope } from '../src/infra/store.js'
import { ingest } from '../src/server/ingest.js'
import { envelopeId, NORMAL, stripUndefined } from './fixtures.js'

const url = process.env.DATABASE_URL
const describeDb = url ? describe : describe.skip

let pool: pg.Pool

beforeAll(async () => {
  if (!url) return
  pool = new pg.Pool({ connectionString: url })
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(pool)
})

afterAll(async () => {
  await pool?.end()
})

describeDb('T-3 스키마 강제', () => {
  it('출처 없는 관측치는 스키마 수준에서 실패한다 (I-2)', async () => {
    await expect(
      pool.query(
        `INSERT INTO observation (source_id, metric, occurred_at, value)
         VALUES (NULL, 'society.party.transition', now(), '{}'::jsonb)`,
      ),
    ).rejects.toThrow(/null value in column "source_id"/i)
  })

  it('없는 출처를 가리키는 관측치도 실패한다', async () => {
    await expect(
      pool.query(
        `INSERT INTO observation (source_id, metric, occurred_at, value)
         VALUES (999999, 'society.party.transition', now(), '{}'::jsonb)`,
      ),
    ).rejects.toThrow(/foreign key/i)
  })

  it('같은 event_id를 두 번 넣으면 스키마 수준에서 실패한다', async () => {
    const id = envelopeId()
    const insert = () =>
      pool.query(
        `INSERT INTO source (kind, publisher, event_id, content_hash, occurred_at)
         VALUES ('federation_event', 'society', $1, 'h', now())`,
        [id],
      )
    await insert()
    await expect(insert()).rejects.toThrow(/duplicate key/i)
  })

  it('SOURCE.kind는 세 값을 받는다 — repo_aggregate는 T-8에서 쓴다', async () => {
    await expect(
      pool.query(
        `INSERT INTO source (kind, publisher, event_id, content_hash, occurred_at)
         VALUES ('repo_aggregate', 'a_guild', $1, 'h', now())`,
        [envelopeId()],
      ),
    ).resolves.toBeTruthy()
    await expect(
      pool.query(
        `INSERT INTO source (kind, publisher, event_id, content_hash, occurred_at)
         VALUES ('nonsense', 'x', $1, 'h', now())`,
        [envelopeId()],
      ),
    ).rejects.toThrow()
  })
})

describeDb('T-2-① 멱등', () => {
  it('같은 id·같은 페이로드 재전송은 중복 저장을 만들지 않는다', async () => {
    const e = NORMAL.transition()
    const first = await ingest(e, { pool })
    const second = await ingest(e, { pool })

    expect(first.ok && first.result.status).toBe('stored')
    expect(second.ok && second.result.status).toBe('duplicate')

    const { rows } = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM source WHERE event_id = $1',
      [e['id']],
    )
    expect(rows[0]!.n).toBe('1')
  })

  it('scores 순서가 달라도 정렬해 저장한다', async () => {
    const e = NORMAL.evaluation()
    const stored = await ingest(e, { pool })
    expect(stored.ok).toBe(true)
    const { rows } = await pool.query<{ value: { scores: number[] } }>(
      `SELECT o.value FROM observation o JOIN source s ON s.id = o.source_id WHERE s.event_id = $1`,
      [e['id']],
    )
    expect(rows[0]!.value.scores).toEqual([3, 4, 5])
  })

  it('저장된 id에 다른 페이로드가 오면 조용히 버리지 않고 거부한다 (R3-2)', async () => {
    const e = NORMAL.transition()
    await ingest(e, { pool })

    const tampered = structuredClone(e)
    ;(tampered['data'] as Record<string, unknown>)['roleCount'] = 99
    const verdict = await ingest(tampered, { pool })

    expect(verdict.ok).toBe(false)
    if (verdict.ok) return
    expect(verdict.error.message).toBe('ID_HASH_MISMATCH')

    const { rows } = await pool.query<{ value: { roleCount: number } }>(
      `SELECT o.value FROM observation o JOIN source s ON s.id = o.source_id WHERE s.event_id = $1`,
      [e['id']],
    )
    // 먼저 저장된 것이 덮이지 않는다.
    expect(rows[0]!.value.roleCount).toBe(3)
  })
})

describeDb('T-2-② 저장 전 거부', () => {
  it('위반 이벤트는 SOURCE·OBSERVATION에 남지 않는다', async () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'

    const verdict = await ingest(e, { pool })
    expect(verdict.ok).toBe(false)

    const { rows } = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM source WHERE event_id = $1',
      [e['id']],
    )
    expect(rows[0]!.n).toBe('0')
  })

  it('거부 기록에 페이로드가 남지 않는다 — 필드명만', async () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'
    await ingest(e, { pool })

    const { rows } = await pool.query<{ code: string; fields: string[] }>(
      'SELECT code, fields FROM rejection WHERE envelope_id = $1',
      [e['id']],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]!.code).toBe('FIELD_NOT_ALLOWED')
    expect(rows[0]!.fields).toContain('data.realName')
    expect(JSON.stringify(rows[0])).not.toContain('홍길동')
  })
})

describeDb('T-2-③ 출처', () => {
  it('저장된 관측치에 봉투의 출처가 붙는다', async () => {
    const e = stripUndefined(NORMAL.consult())
    await ingest(e, { pool })

    const { rows } = await pool.query<{
      publisher: string
      event_id: string
      content_hash: string
      metric: string
      party_pid: string | null
    }>(
      `SELECT s.publisher, s.event_id, s.content_hash, o.metric, o.party_pid
       FROM observation o JOIN source s ON s.id = o.source_id WHERE s.event_id = $1`,
      [e['id']],
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]!.publisher).toBe('society')
    expect(rows[0]!.content_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(rows[0]!.metric).toBe('society.agent.consult')
    // consult는 파티에 속하지 않는다.
    expect(rows[0]!.party_pid).toBeNull()
  })
})

describeDb('직접 저장 경로', () => {
  it('storeEnvelope도 같은 멱등 판정을 한다', async () => {
    const row = {
      eventId: envelopeId(),
      publisher: 'society',
      contentHash: 'abc',
      occurredAt: '2026-08-05T09:00:00Z',
      dataschema: 'society.event/1.0',
      isTest: false,
      metric: 'society.party.transition',
      value: { to: 'Completed' },
      partyPid: null,
      participantPid: null,
    }
    expect((await storeEnvelope(row, pool)).kind).toBe('stored')
    expect((await storeEnvelope(row, pool)).kind).toBe('duplicate')
    expect((await storeEnvelope({ ...row, contentHash: 'zzz' }, pool)).kind).toBe('hash_mismatch')
  })
})
