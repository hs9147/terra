import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { registerAll } from '../src/infra/registry.js'
import { newBusEventId, recordDelivery, undelivered } from '../src/infra/delivery.js'
import { CATALOG } from '../src/core/indicators/catalog.js'

/**
 * T-7 발행 증적.
 *
 * **보내는 일은 아직 없다** — society A2A 인바운드(`S-11`)가 서지 않았다.
 * 여기서 고정하는 것은 **응답을 받아 적는 자리**이고, 그 자리가
 * 계약(society `work-order.md` §S-11)과 어긋나면 첫 발신에서 깨진다.
 */

const url = process.env.DATABASE_URL
const describeDb = url ? describe : describe.skip

let pool: pg.Pool

beforeAll(async () => {
  if (!url) return
  pool = new pg.Pool({ connectionString: url })
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(pool)
  await registerAll(CATALOG, pool)
})

afterAll(async () => {
  await pool?.end()
})

/** Finding 하나를 직접 넣는다 — 이 시험이 보는 것은 계산이 아니라 발행 증적이다 */
async function seedFinding(): Promise<string> {
  const run = await pool.query<{ id: string }>(
    `INSERT INTO computation_run (period_start, period_end, watermark, run_hash, input_snapshot)
     VALUES ('2026-07-01', '2026-08-01', '2026-08-01', $1, '{}') RETURNING id`,
    [`h-${Math.random().toString(36).slice(2)}`],
  )
  const runId = run.rows[0]!.id
  const finding = await pool.query<{ id: string }>(
    `INSERT INTO finding
       (run_id, indicator_key, confidence, narrative, caveats, computation_ids)
     VALUES ($1, 'party.completion_rate', '확정', '서술', ARRAY['주의'], ARRAY[1]::bigint[])
     RETURNING id`,
    [runId],
  )
  return finding.rows[0]!.id
}

describeDb('T-7 발행 증적', () => {
  it('게시된 발신을 적는다', async () => {
    const findingId = await seedFinding()
    const out = await recordDelivery({
      findingId,
      kind: 'periodic_report',
      busEventId: newBusEventId(),
      result: { posted: true, channelPid: 'c-abc', reason: 'POSTED' },
    }, pool)
    expect(out.kind).toBe('recorded')
  })

  it('미게시도 적는다 — 안 실린 것을 남기지 않으면 이유를 물을 자리가 없다', async () => {
    const findingId = await seedFinding()
    const out = await recordDelivery({
      findingId,
      kind: 'threshold_alert',
      busEventId: newBusEventId(),
      result: { posted: false, channelPid: null, reason: 'NO_TARGET_CHANNEL' },
    }, pool)
    expect(out.kind).toBe('recorded')
  })

  it('같은 Finding을 두 번 적지 않는다 — 그리고 던지지 않는다', async () => {
    // 던지면 한 건의 중복이 그 실행의 나머지 발신을 멈춘다
    const findingId = await seedFinding()
    const first = { findingId, kind: 'periodic_report' as const, busEventId: newBusEventId(),
      result: { posted: true, channelPid: 'c-1', reason: 'POSTED' as const } }
    expect((await recordDelivery(first, pool)).kind).toBe('recorded')
    expect((await recordDelivery({ ...first, busEventId: newBusEventId() }, pool)).kind).toBe('duplicate')
  })

  it('게시됐다는데 채널이 없으면 스키마가 막는다', async () => {
    // 어긋난 행은 증적이 아니라 오해의 근거다
    const findingId = await seedFinding()
    await expect(recordDelivery({
      findingId,
      kind: 'periodic_report',
      busEventId: newBusEventId(),
      result: { posted: true, channelPid: null, reason: 'POSTED' },
    }, pool)).rejects.toThrow()
  })

  it('society가 정하지 않은 사유는 들어가지 않는다', async () => {
    // 자유 텍스트를 두면 사유에 채널명·파티명이 섞여 가명화가 우회된다
    const findingId = await seedFinding()
    await expect(recordDelivery({
      findingId,
      kind: 'periodic_report',
      busEventId: newBusEventId(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result: { posted: false, channelPid: null, reason: 'CHANNEL_BUSY' as any },
    }, pool)).rejects.toThrow()
  })

  it('보낸 사실은 고쳐 쓸 수 없다', async () => {
    const findingId = await seedFinding()
    await recordDelivery({
      findingId,
      kind: 'periodic_report',
      busEventId: newBusEventId(),
      result: { posted: true, channelPid: 'c-2', reason: 'POSTED' },
    }, pool)
    await expect(
      pool.query('UPDATE delivery SET reason = $1 WHERE finding_id = $2', ['DUPLICATE', findingId]),
    ).rejects.toThrow()
  })

  it('아직 안 보낸 Finding을 고른다 — 보내는 쪽이 붙을 때 쓴다', async () => {
    const a = await seedFinding()
    const runId = (await pool.query<{ run_id: string }>(
      'SELECT run_id FROM finding WHERE id = $1', [a],
    )).rows[0]!.run_id

    expect(await undelivered(runId, pool)).toEqual([a])
    await recordDelivery({
      findingId: a,
      kind: 'periodic_report',
      busEventId: newBusEventId(),
      result: { posted: true, channelPid: 'c-3', reason: 'POSTED' },
    }, pool)
    expect(await undelivered(runId, pool)).toEqual([])
  })
})
