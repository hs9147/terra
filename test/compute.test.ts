import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { registerAll } from '../src/infra/registry.js'
import { runComputation } from '../src/infra/compute.js'
import { ingest } from '../src/server/ingest.js'
import { CATALOG } from '../src/core/indicators/catalog.js'
import { compute, COMPUTABLE, type EngineInput, type Observation } from '../src/core/compute/indicators.js'
import { runHash, snapshotOf } from '../src/core/compute/run.js'
import { envelopeId, NORMAL, PID, stripUndefined } from './fixtures.js'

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

const PERIOD = { start: '2026-07-01T00:00:00Z', end: '2026-08-01T00:00:00Z' }
const W = '2026-08-01T00:00:00Z'

function obs(partial: Partial<Observation> & { metric: string }): Observation {
  return {
    occurredAt: '2026-07-10T00:00:00Z',
    value: {},
    partyPid: null,
    participantPid: null,
    ...partial,
  }
}

function input(observations: Observation[], extra: Partial<EngineInput> = {}): EngineInput {
  return { observations, lagSeconds: [], rejections: [], ...extra }
}

describe('결정론 (I-1 · I-3)', () => {
  it('모든 등록 지표에 실행이 있다 — 정의만 있고 계산이 없는 지표를 남기지 않는다', () => {
    for (const def of CATALOG) expect(COMPUTABLE, def.key).toContain(def.key)
  })

  it('입력 순서가 달라도 같은 결과다', () => {
    const rows = [
      obs({ metric: 'society.party.transition', value: { to: 'Completed' }, partyPid: PID.party }),
      obs({
        metric: 'society.party.transition',
        occurredAt: '2026-07-20T00:00:00Z',
        value: { to: 'Cancelled' },
        partyPid: PID.party2,
      }),
    ]
    const a = compute('party.completion_rate', input(rows), PERIOD)
    const b = compute('party.completion_rate', input([...rows].reverse()), PERIOD)
    expect(a).toEqual(b)
    expect(a!.value['rate']).toBe(0.5)
  })

  it('스냅샷 해시는 순서에 좌우되지 않는다', () => {
    const e = [
      { eventId: 'b', contentHash: '2' },
      { eventId: 'a', contentHash: '1' },
    ]
    expect(snapshotOf(e, [], W).hash).toBe(snapshotOf([...e].reverse(), [], W).hash)
  })

  it('runHash에 시각이나 실행 순서가 들어가지 않는다', () => {
    const snapshot = snapshotOf([{ eventId: 'a', contentHash: '1' }], [], W)
    const args = { period: PERIOD, snapshot, indicatorVersions: { 'party.completion_rate': 1 } }
    expect(runHash(args)).toBe(runHash(args))
  })

  it('거부가 늘면 runHash가 바뀐다 — 거부도 계산의 입력이다', () => {
    const e = [{ eventId: 'a', contentHash: '1' }]
    const v = { 'system.rejection_count': 1 }
    const none = snapshotOf(e, [], W)
    const one = snapshotOf(e, [{ id: '7', code: 'FIELD_NOT_ALLOWED' }], W)
    expect(runHash({ period: PERIOD, snapshot: none, indicatorVersions: v })).not.toBe(
      runHash({ period: PERIOD, snapshot: one, indicatorVersions: v }),
    )
  })

  it('지표 버전이 바뀌면 runHash가 바뀐다', () => {
    const snapshot = snapshotOf([{ eventId: 'a', contentHash: '1' }], [], W)
    expect(runHash({ period: PERIOD, snapshot, indicatorVersions: { k: 1 } })).not.toBe(
      runHash({ period: PERIOD, snapshot, indicatorVersions: { k: 2 } }),
    )
  })

  it('마감이 바뀌면 runHash가 바뀐다', () => {
    const early = snapshotOf([{ eventId: 'a', contentHash: '1' }], [], '2026-07-15T00:00:00Z')
    const late = snapshotOf([{ eventId: 'a', contentHash: '1' }], [], W)
    const v = { k: 1 }
    expect(runHash({ period: PERIOD, snapshot: early, indicatorVersions: v })).not.toBe(
      runHash({ period: PERIOD, snapshot: late, indicatorVersions: v }),
    )
  })
})

describe('지표 계산', () => {
  it('신규 유입 — 이전에 나타난 참여자는 신규가 아니다', () => {
    const rows = [
      obs({
        metric: 'society.party.membership',
        occurredAt: '2026-06-01T00:00:00Z',
        value: { action: 'joined' },
        participantPid: PID.participant,
      }),
      obs({
        metric: 'society.party.membership',
        value: { action: 'joined' },
        participantPid: PID.participant,
      }),
      obs({
        metric: 'society.party.membership',
        value: { action: 'joined' },
        participantPid: PID.party2,
      }),
    ]
    expect(compute('participant.inflow', input(rows), PERIOD)!.value['count']).toBe(1)
  })

  it('중도 이탈률 — expired는 이탈이 아니다', () => {
    const rows = [
      obs({ metric: 'society.party.membership', value: { action: 'joined' } }),
      obs({ metric: 'society.party.membership', value: { action: 'joined' } }),
      obs({ metric: 'society.party.membership', value: { action: 'left', reason: 'withdrew' } }),
      obs({ metric: 'society.party.membership', value: { action: 'left', reason: 'expired' } }),
    ]
    const r = compute('party.dropout_rate', input(rows), PERIOD)!
    expect(r.value).toMatchObject({ withdrew: 1, joined: 2, rate: 0.5 })
  })

  it('평가 참여율 — 파티별 비율의 평균이 아니라 합의 비다', () => {
    const rows = [
      obs({
        metric: 'society.evaluation.completed',
        value: { scores: [5, 4], evaluatorCount: 2, expectedCount: 2 },
      }),
      obs({
        metric: 'society.evaluation.completed',
        value: { scores: [3, 3, 1], evaluatorCount: 3, expectedCount: 8 },
      }),
    ]
    const r = compute('evaluation.participation_rate', input(rows), PERIOD)!
    // 평균이면 (1 + 0.375)/2 = 0.6875. 합의 비는 5/10 = 0.5.
    expect(r.value['rate']).toBe(0.5)
  })

  it('점수 분포 — 파티를 가로질러 합친다', () => {
    const rows = [
      obs({ metric: 'society.evaluation.completed', value: { scores: [5, 4] } }),
      obs({ metric: 'society.evaluation.completed', value: { scores: [4] } }),
    ]
    const r = compute('evaluation.score_distribution', input(rows), PERIOD)!
    expect(r.value['histogram']).toEqual({ '4': 2, '5': 1 })
  })

  it('자문 채택률 — C1만 세고 null은 분모에서 빠진다', () => {
    const rows = [
      obs({ metric: 'society.agent.consult', value: { channelKind: 'C1', adopted: true } }),
      obs({ metric: 'society.agent.consult', value: { channelKind: 'C1', adopted: false } }),
      obs({ metric: 'society.agent.consult', value: { channelKind: 'C1', adopted: null } }),
      obs({ metric: 'society.agent.consult', value: { channelKind: 'C3', adopted: true } }),
    ]
    const r = compute('consult.adoption_rate', input(rows), PERIOD)!
    expect(r.value).toMatchObject({ adopted: 1, decided: 2, rate: 0.5 })

    // 이용률은 C1~C4 전부다.
    const usage = compute('consult.usage', input(rows), PERIOD)!
    expect(usage.value['total']).toBe(4)
  })

  it('자문 시간축은 consultedAt이다 — 봉투 time이 아니다 (R3-1)', () => {
    const rows = [
      // 7월 말 자문인데 판정 발신은 8월(기간 밖)이다.
      obs({
        metric: 'society.agent.consult',
        occurredAt: '2026-08-02T00:00:00Z',
        value: { channelKind: 'C1', adopted: true, consultedAt: '2026-07-30T00:00:00Z' },
      }),
      // 반대로 7월 발신인데 자문은 6월이다 -- 이전 기간 몫이다.
      obs({
        metric: 'society.agent.consult',
        occurredAt: '2026-07-02T00:00:00Z',
        value: { channelKind: 'C1', adopted: false, consultedAt: '2026-06-29T00:00:00Z' },
      }),
    ]
    const usage = compute('consult.usage', input(rows), PERIOD)!
    expect(usage.value['total']).toBe(1)

    const adoption = compute('consult.adoption_rate', input(rows), PERIOD)!
    // 기간 안의 자문 1건만 판정 분모에 든다.
    expect(adoption.value).toMatchObject({ adopted: 1, decided: 1 })
  })

  it('등록 편성은 참여로 세지 않는다 (IR-3 T③)', () => {
    const rows = [
      obs({
        metric: 'society.party.membership',
        value: { action: 'joined', reason: 'selected' },
        partyPid: PID.party,
        participantPid: PID.participant,
      }),
      // 솔로 파티의 등록 -- 같은 기간, 다른 사람. 참여가 아니다.
      obs({
        metric: 'society.party.membership',
        value: { action: 'joined', reason: 'enrolled' },
        partyPid: PID.party2,
        participantPid: 'SOLOAAAAA234567BCDEFGHJKLM',
      }),
    ]
    expect(compute('participant.inflow', input(rows), PERIOD)!.value['count']).toBe(1)

    // 이탈률의 분모에서도 빠진다 -- 들면 가입자 수만큼 희석된다.
    const withLeave = [
      ...rows,
      obs({
        metric: 'society.party.membership',
        value: { action: 'left', reason: 'withdrew' },
        partyPid: PID.party,
        participantPid: PID.participant,
      }),
    ]
    const dropout = compute('party.dropout_rate', input(withLeave), PERIOD)!
    expect(dropout.value).toMatchObject({ withdrew: 1, joined: 1 })
  })

  it('충원 시간 — expired로 끝난 건은 빠진다', () => {
    const rows = [
      obs({
        metric: 'society.recruitment',
        occurredAt: '2026-07-01T00:00:00Z',
        value: { phase: 'posted', roleKey: 'art' },
        partyPid: PID.party,
      }),
      obs({
        metric: 'society.recruitment',
        occurredAt: '2026-07-03T00:00:00Z',
        value: { phase: 'filled', roleKey: 'art' },
        partyPid: PID.party,
      }),
      obs({
        metric: 'society.recruitment',
        occurredAt: '2026-07-01T00:00:00Z',
        value: { phase: 'posted', roleKey: 'code' },
        partyPid: PID.party,
      }),
      obs({
        metric: 'society.recruitment',
        occurredAt: '2026-07-09T00:00:00Z',
        value: { phase: 'expired', roleKey: 'code' },
        partyPid: PID.party,
      }),
    ]
    const r = compute('role.fill_time', input(rows), PERIOD)!
    expect(r.value).toMatchObject({ count: 1, medianSeconds: 2 * 86400 })
  })

  it('검수 반려 — Delivered→Executing이 반려, Delivered→Evaluating이 통과다', () => {
    const rows = [
      obs({ metric: 'society.party.transition', value: { from: 'Delivered', to: 'Executing' } }),
      obs({ metric: 'society.party.transition', value: { from: 'Delivered', to: 'Evaluating' } }),
      obs({ metric: 'society.party.transition', value: { from: 'Delivered', to: 'Evaluating' } }),
      // 검수 단계가 아닌 전이는 분모에 들어가지 않는다.
      obs({ metric: 'society.party.transition', value: { from: 'Settling', to: 'Completed' } }),
    ]
    const r = compute('review.rejection_rate', input(rows), PERIOD)!
    expect(r.value).toMatchObject({ rejected: 1, reviewed: 3 })
    expect(r.value['rate']).toBeCloseTo(1 / 3)
  })

  it('유효 전이 쌍 밖의 전이를 거부하지 않고 센다 (R3-7)', () => {
    const rows = [
      obs({ metric: 'society.party.transition', value: { from: 'Draft', to: 'Settling' } }),
      obs({ metric: 'society.party.transition', value: { from: 'Draft', to: 'Recruiting' } }),
    ]
    const r = compute('system.unexpected_transition', input(rows), PERIOD)!
    expect(r.value).toMatchObject({ total: 1, pairs: { 'Draft→Settling': 1 } })
  })

  it('빈 분모는 0이 아니라 null이다 — 계산하지 않은 것과 0은 다르다', () => {
    const r = compute('party.completion_rate', input([]), PERIOD)!
    expect(r.value['rate']).toBeNull()
    expect(r.inputCount).toBe(0)
  })

  it('기간은 [start, end)다 — 이어지는 기간이 겹치지 않는다', () => {
    const atEnd = obs({
      metric: 'society.party.transition',
      occurredAt: PERIOD.end,
      value: { to: 'Completed' },
    })
    expect(compute('party.completion_rate', input([atEnd]), PERIOD)!.inputCount).toBe(0)
  })
})

describeDb('T-5 실행', () => {
  async function seed(occurredAt: string) {
    const e = { ...NORMAL.transition(), id: envelopeId(), time: occurredAt }
    const r = await ingest(e, { pool })
    expect(r.ok).toBe(true)
    return e
  }

  it('동일 입력 재실행 시 runHash가 일치한다 (I-3)', async () => {
    await seed('2026-07-05T00:00:00Z')
    const first = await runComputation(PERIOD, W, pool)
    const second = await runComputation(PERIOD, W, pool)

    expect(second.runHash).toBe(first.runHash)
    expect(second.snapshot).toEqual(first.snapshot)
    expect(second.computed).toEqual(first.computed)

    // 같은 실행이지 새 실행이 아니다 — 행이 둘이면 같은 기간 리포트가 둘이 된다.
    expect(first.kind).toBe('created')
    expect(second.kind).toBe('unchanged')
    expect(second.runId).toBe(first.runId)
  })

  it('계산이 참조한 지표 버전이 함께 저장된다', async () => {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM computation c
       JOIN indicator_version iv
         ON iv.indicator_key = c.indicator_key AND iv.version = c.indicator_version`,
    )
    expect(Number(rows[0]!.n)).toBeGreaterThan(0)
  })

  it('정의 없는 수치를 남길 수 없다 — 스키마 수준에서 막힌다', async () => {
    const run = await pool.query<{ id: string }>('SELECT id FROM computation_run LIMIT 1')
    await expect(
      pool.query(
        `INSERT INTO computation (run_id, indicator_key, indicator_version, value, input_count)
         VALUES ($1, 'ghost.metric', 1, '{}'::jsonb, 0)`,
        [run.rows[0]!.id],
      ),
    ).rejects.toThrow(/foreign key/i)
  })

  it('과거 실행을 고쳐 쓸 수 없다 — 스키마 수준에서 막힌다', async () => {
    await expect(
      pool.query(`UPDATE computation_run SET run_hash = '조작'`),
    ).rejects.toThrow(/불변/)
    await expect(pool.query('DELETE FROM computation')).rejects.toThrow(/불변/)
  })

  it('지연 도착분은 재계산하지 않고 다음 실행이 이전 실행을 참조한다 (D-7)', async () => {
    const before = await pool.query<{ run_hash: string }>(
      'SELECT run_hash FROM computation_run ORDER BY id LIMIT 1',
    )

    // 마감 안에 드는 time인데 이전 실행 뒤에 도착한 이벤트.
    await seed('2026-07-06T00:00:00Z')
    const next = await runComputation(PERIOD, W, pool)

    expect(next.lateArrivalCount).toBeGreaterThan(0)
    expect(next.previousRunId).not.toBeNull()

    // 과거 실행의 run_hash와 결과는 변경되지 않는다.
    const after = await pool.query<{ run_hash: string }>(
      'SELECT run_hash FROM computation_run ORDER BY id LIMIT 1',
    )
    expect(after.rows[0]!.run_hash).toBe(before.rows[0]!.run_hash)
  })

  it('자문 이벤트가 저장되고 consult.usage가 산출된다 (IR-2 완료 판정)', async () => {
    // 봉투 time은 2026-08-05, consultedAt은 2026-08-02다 -- C1의 72시간 지연.
    const r = await ingest(stripUndefined(NORMAL.consult()), { pool })
    expect(r.ok).toBe(true)

    // 마감을 자문보다 앞에 두어도 자문 계열만 W+72h로 흡수된다(3차 답변 R3-1).
    const period = { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }
    const run = await runComputation(period, '2026-08-03T00:00:00Z', pool)
    const { rows } = await pool.query<{ value: { byChannel: Record<string, number> } }>(
      `SELECT value FROM computation WHERE run_id = $1 AND indicator_key = 'consult.usage'`,
      [run.runId],
    )
    expect(rows[0]!.value.byChannel).toMatchObject({ C1: 1 })
  })

  it('거부 기록이 시스템 건전성 지표의 원천이 된다', async () => {
    const bad = stripUndefined(NORMAL.membership())
    ;(bad['data'] as Record<string, unknown>)['realName'] = '홍길동'
    await ingest(bad, { pool })

    const period = { start: '2020-01-01T00:00:00Z', end: '2099-01-01T00:00:00Z' }
    const run = await runComputation(period, '2099-01-01T00:00:00Z', pool)
    const { rows } = await pool.query<{ value: { total: number } }>(
      `SELECT value FROM computation WHERE run_id = $1 AND indicator_key = 'system.rejection_count'`,
      [run.runId],
    )
    expect(rows[0]!.value.total).toBeGreaterThan(0)
  })
})
