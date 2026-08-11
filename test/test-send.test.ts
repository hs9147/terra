import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { registerAll } from '../src/infra/registry.js'
import { runComputation } from '../src/infra/compute.js'
import { collect, format } from '../src/infra/evidence.js'
import { ingest } from '../src/server/ingest.js'
import { CATALOG } from '../src/core/indicators/catalog.js'
import { isTestSchema } from '../src/core/contract/whitelist.js'
import { representative } from '../src/core/contract/reject.js'
import { validate } from '../src/core/contract/validate.js'
import { envelopeId, NORMAL, testSend } from './fixtures.js'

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

const PERIOD = { start: '2026-07-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }
const W = '2026-09-01T00:00:00Z'

describe('테스트 발신 표시 (R5-1)', () => {
  it('접미로 가른다 — 봉투 키가 늘지 않는다', () => {
    expect(isTestSchema('society.event/1.0+test')).toBe(true)
    expect(isTestSchema('society.event/1.0')).toBe(false)
    expect(isTestSchema(undefined)).toBe(false)
  })

  it('테스트 봉투도 계약 검증을 그대로 통과한다', () => {
    // 분류이지 면제가 아니다 -- 위반은 테스트여도 거부된다.
    expect(validate(testSend()).ok).toBe(true)
  })

  it('테스트 봉투의 계약 위반도 거부된다', () => {
    const e = testSend()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'
    expect(validate(e).ok).toBe(false)
  })
})

describe('대표 코드는 심각도 순이다 (R5-5)', () => {
  it('실명 유입이 형식 오류보다 앞선다', () => {
    expect(
      representative([
        { code: 'PID_FORMAT', field: 'subject' },
        { code: 'FIELD_NOT_ALLOWED', field: 'data.realName' },
      ]),
    ).toBe('FIELD_NOT_ALLOWED')
  })

  it('검증 순서가 아니라 심각도가 고른다', () => {
    // 앞에 온 것이 대표가 되면 가장 무거운 위반이 가려진다.
    expect(
      representative([
        { code: 'UNKNOWN_DATASCHEMA', field: 'dataschema' },
        { code: 'ID_HASH_MISMATCH', field: 'id' },
      ]),
    ).toBe('ID_HASH_MISMATCH')
  })

  it('하나뿐이면 그것이 대표다', () => {
    expect(representative([{ code: 'SUBJECT_RULE', field: 'subject' }])).toBe('SUBJECT_RULE')
  })
})

describeDb('저장과 계산의 분리', () => {
  it('테스트 발신은 저장되되 실데이터와 구분된다', async () => {
    const t = testSend()
    expect((await ingest(t, { pool })).ok).toBe(true)

    const { rows } = await pool.query<{ is_test: boolean; dataschema: string }>(
      'SELECT is_test, dataschema FROM source WHERE event_id = $1',
      [t['id']],
    )
    expect(rows[0]).toMatchObject({ is_test: true, dataschema: 'society.event/1.0+test' })
  })

  it('테스트 발신은 계산 입력에서 빠진다', async () => {
    const before = await runComputation(PERIOD, W, pool)
    const completion = before.computed.find((c) => c.key === 'party.completion_rate')!
    // 테스트분 1건이 이미 저장돼 있으나 입력에 들어가지 않았다.
    expect(completion.inputCount).toBe(0)
  })

  it('리허설이 runHash를 흔들지 않는다 — 스냅샷에서도 빠진다', async () => {
    const before = await runComputation(PERIOD, W, pool)

    // 리허설을 한 번 더 돌린 상황.
    await ingest({ ...testSend(), id: envelopeId() }, { pool })
    const after = await runComputation(PERIOD, W, pool)

    expect(after.runHash).toBe(before.runHash)
    expect(after.kind).toBe('unchanged')
  })

  it('실데이터가 들어오면 runHash가 바뀐다', async () => {
    const before = await runComputation(PERIOD, W, pool)
    const real = { ...NORMAL.transition(), id: envelopeId() }
    ;(real['data'] as Record<string, unknown>)['to'] = 'Completed'
    await ingest(real, { pool })

    const after = await runComputation(PERIOD, W, pool)
    expect(after.runHash).not.toBe(before.runHash)
    expect(after.computed.find((c) => c.key === 'party.completion_rate')!.inputCount).toBe(1)
  })
})

describeDb('거부 응답과 기록', () => {
  it('violations가 (필드, 사유) 쌍을 준다 — 값은 없다', async () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'
    ;(e['data'] as Record<string, unknown>)['participantPid'] = 'hong gil dong'

    const verdict = await ingest(e, { pool })
    expect(verdict.ok).toBe(false)
    if (verdict.ok) return

    // 실명 유입이 형식 오류를 가리지 않는다.
    expect(verdict.error.message).toBe('FIELD_NOT_ALLOWED')
    expect(verdict.error.data.violations).toContainEqual({
      field: 'data.realName',
      code: 'FIELD_NOT_ALLOWED',
    })
    expect(verdict.error.data.violations).toContainEqual({
      field: 'data.participantPid',
      code: 'PID_FORMAT',
    })
    expect(JSON.stringify(verdict)).not.toContain('홍길동')
  })

  it('테스트 발신의 거부는 rejection 지표에서 빠진다', async () => {
    const bad = testSend()
    ;(bad['data'] as Record<string, unknown>)['realName'] = '홍길동'
    await ingest(bad, { pool })

    const { rows } = await pool.query<{ is_test: boolean }>(
      'SELECT is_test FROM rejection WHERE envelope_id = $1',
      [bad['id']],
    )
    expect(rows[0]!.is_test).toBe(true)

    const run = await runComputation(PERIOD, W, pool)
    const { rows: comp } = await pool.query<{ value: { total: number } }>(
      `SELECT value FROM computation WHERE run_id = $1 AND indicator_key = 'system.rejection_count'`,
      [run.runId],
    )
    // 실데이터 거부 1건만 센다 -- 리허설 거부는 빠진다.
    expect(comp[0]!.value.total).toBe(1)
  })
})

describeDb('증적 조회 (R5-4)', () => {
  it('저장·거부·스키마 강제를 한 번에 보인다', async () => {
    const e = await collect(pool)

    expect(e.stored.length).toBeGreaterThan(0)
    expect(e.stored.every((s) => s.sourceLinked)).toBe(true)
    expect(e.stored.some((s) => s.isTest)).toBe(true)
    expect(e.rejected.length).toBeGreaterThan(0)

    // 주장이 아니라 실행으로 보인다.
    expect(e.sourceRequired.blocked).toBe(true)
    expect(e.sourceRequired.error).toMatch(/source_id/)
  })

  it('탐침이 아무것도 남기지 않는다 — 읽기 전용이다', async () => {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM observation WHERE metric = 'evidence.probe'`,
    )
    expect(rows[0]!.n).toBe('0')
  })

  it('출력에 실데이터와 테스트가 갈려 나온다', async () => {
    const text = format(await collect(pool))
    expect(text).toContain('TEST')
    expect(text).toMatch(/실데이터 \d+건 · 테스트 발신 \d+건/)
  })
})
