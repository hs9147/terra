import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { registerAll } from '../src/infra/registry.js'
import { runComputation } from '../src/infra/compute.js'
import { buildForRun } from '../src/infra/finding.js'
import { ingest } from '../src/server/ingest.js'
import { CATALOG } from '../src/core/indicators/catalog.js'
import {
  assertNoIndividual,
  buildFindings,
  gradeConfidence,
  TEMPLATES,
  type ComputationRow,
  type IndicatorMeta,
  type RunMeta,
} from '../src/core/finding/build.js'
import { assertNoLiteralNumbers, formatValue, render } from '../src/core/finding/narrative.js'
import { COMPUTABLE } from '../src/core/compute/indicators.js'
import { envelopeId, NORMAL, PID } from './fixtures.js'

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

const RUN: RunMeta = { periodLabel: '2026-07', lateArrivalCount: 0, previousRunHash: null }

function meta(over: Partial<IndicatorMeta> = {}): IndicatorMeta {
  return { key: 'party.completion_rate', minAggregation: 5, caveats: ['주의'], hasUpstreamRule: false, ...over }
}

function comp(over: Partial<ComputationRow> = {}): ComputationRow {
  return {
    id: '1',
    indicatorKey: 'party.completion_rate',
    version: 1,
    value: { rate: 0.5, completed: 3, terminal: 6 },
    inputCount: 6,
    ...over,
  }
}

describe('서술 — 수치는 생성하지 않는다 (I-1)', () => {
  it('모든 지표에 서술 형판이 있다', () => {
    for (const key of COMPUTABLE) expect(Object.keys(TEMPLATES), key).toContain(key)
  })

  it('모든 형판의 글자 부분에 숫자가 없다 — 토큰만이 수치를 낳는다', () => {
    for (const [key, template] of Object.entries(TEMPLATES)) {
      expect(() => assertNoLiteralNumbers(template), key).not.toThrow()
    }
  })

  it('손으로 적은 수치가 든 형판은 거부된다', () => {
    expect(() => assertNoLiteralNumbers('완료율은 50%다.')).toThrow(/수치가 있다/)
  })

  it('채우지 못한 토큰은 깨진 인용으로 남지 않고 던진다', () => {
    expect(() =>
      render('{{ghost.metric/rate}}', { periodLabel: '2026-07', value: () => undefined }),
    ).toThrow(/채우지 못한 토큰/)
  })

  it('서술이 참조한 계산 id가 함께 나온다', () => {
    const rendered = render('{{a/rate}} 그리고 {{b/rate}}', {
      periodLabel: '2026-07',
      value: (key) => ({ text: '50.0%', computationId: key === 'a' ? '7' : '9' }),
    })
    expect(rendered.text).toBe('50.0% 그리고 50.0%')
    expect(rendered.computationIds).toEqual(['7', '9'])
  })

  it('형식이 결정론적이다', () => {
    expect(formatValue('rate', 0.5)).toBe('50.0%')
    expect(formatValue('medianSeconds', 172800)).toBe('2.0일')
    expect(formatValue('medianSeconds', 7200)).toBe('2.0시간')
    expect(formatValue('count', 3)).toBe('3')
    expect(() => formatValue('rate', null)).toThrow(/빈 값/)
  })
})

describe('신뢰 등급 (I-5)', () => {
  it('관측된 것만으로 선 지표는 확정이다', () => {
    expect(gradeConfidence(meta(), RUN)).toBe('확정')
  })

  it('판정이 terra 밖에 있으면 추정이다 — 관측하지 않고 받아 적었다', () => {
    expect(gradeConfidence(meta({ hasUpstreamRule: true }), RUN)).toBe('추정')
  })

  it('지연분이 섞인 실행은 추정이다 — 그 기간을 다 본 것이 아니다', () => {
    expect(gradeConfidence(meta(), { ...RUN, lateArrivalCount: 2 })).toBe('추정')
  })

  it('전망은 산출하지 않는다', () => {
    const { findings } = buildFindings([comp()], [meta()], { ...RUN, lateArrivalCount: 3 })
    expect(findings.map((f) => f.confidence)).not.toContain('전망')
  })
})

describe('Finding 조립', () => {
  it('주의점이 반드시 붙고 원인 귀속의 한계가 명시된다', () => {
    const { findings } = buildFindings([comp()], [meta()], RUN)
    expect(findings).toHaveLength(1)
    expect(findings[0]!.caveats.length).toBeGreaterThan(1)
    expect(findings[0]!.caveats.join(' ')).toContain('왜인지는 귀속하지 않는다')
  })

  it('지연분이 있으면 정정 사실과 이전 실행을 서술한다 (D-7)', () => {
    const { findings } = buildFindings([comp()], [meta()], {
      ...RUN,
      lateArrivalCount: 2,
      previousRunHash: 'abcdef012345aaaa',
    })
    const caveats = findings[0]!.caveats.join(' ')
    expect(caveats).toContain('다시 계산하지 않았고')
    expect(caveats).toContain('abcdef012345')
  })

  it('최소 집계 단위 미달은 보고하지 않고 이유를 남긴다 (P-1)', () => {
    const { findings, omissions } = buildFindings(
      [comp({ inputCount: 2 })],
      [meta({ minAggregation: 5 })],
      RUN,
    )
    expect(findings).toHaveLength(0)
    expect(omissions[0]!.reason).toContain('최소 집계 단위 미달')
  })

  it('분모가 없으면 0으로 적지 않고 뺀다', () => {
    const { findings, omissions } = buildFindings(
      [comp({ value: { rate: null, completed: 0, terminal: 0 }, inputCount: 6 })],
      [meta()],
      RUN,
    )
    expect(findings).toHaveLength(0)
    expect(omissions[0]!.reason).toContain('비어 있다')
  })

  it('미달 버킷은 감추고 합계는 남긴다', () => {
    const { findings } = buildFindings(
      [
        comp({
          indicatorKey: 'consult.usage',
          value: { byChannel: { C1: 9, C3: 2 }, total: 11 },
          inputCount: 11,
        }),
      ],
      [meta({ key: 'consult.usage' })],
      RUN,
    )
    expect(findings[0]!.suppressedBuckets).toEqual(['C3'])
    expect(findings[0]!.caveats.join(' ')).toContain('감췄다')
    // 총량은 관측이다 — 채널별로 못 나눌 뿐이다.
    expect(findings[0]!.narrative).toContain('11건')
  })

  it('개인 단위 식별자가 서술에 들어가면 걸린다 (P-4)', () => {
    expect(() => assertNoIndividual(`참여자 ${PID.participant}가 이탈했다`)).toThrow(/개인 단위/)
    expect(() => assertNoIndividual('완료율은 50.0%다')).not.toThrow()
  })
})

describeDb('T-6 실행', () => {
  let runId: string

  beforeAll(async () => {
    if (!url) return
    for (const t of ['2026-07-02T00:00:00Z', '2026-07-03T00:00:00Z', '2026-07-04T00:00:00Z']) {
      await ingest({ ...NORMAL.transition(), id: envelopeId(), time: t }, { pool })
    }
    for (const t of ['2026-07-05T00:00:00Z', '2026-07-06T00:00:00Z']) {
      const e = { ...NORMAL.transition(), id: envelopeId(), time: t }
      ;(e['data'] as Record<string, unknown>)['to'] = 'Cancelled'
      await ingest(e, { pool })
    }
    const run = await runComputation(
      { start: '2026-07-01T00:00:00Z', end: '2026-08-01T00:00:00Z' },
      '2026-08-01T00:00:00Z',
      pool,
    )
    runId = run.runId
  })

  it('Finding이 만들어지고 신뢰 등급이 붙는다', async () => {
    const outcome = await buildForRun(runId, pool)
    expect(outcome.kind).toBe('created')
    expect(outcome.findings).toBeGreaterThan(0)
    expect(Object.keys(outcome.confidences).every((c) => c === '확정' || c === '추정')).toBe(true)
  })

  it('다시 만들지 않는다 — 게시된 뒤 서술이 바뀌면 DELIVERY와 어긋난다', async () => {
    expect((await buildForRun(runId, pool)).kind).toBe('unchanged')
  })

  it('주의점 없는 Finding은 스키마가 막는다 (I-5)', async () => {
    await expect(
      pool.query(
        `INSERT INTO finding (run_id, indicator_key, confidence, narrative, caveats, computation_ids)
         VALUES ($1, 'x', '확정', '서술', '{}', '{1}')`,
        [runId],
      ),
    ).rejects.toThrow(/finding_caveats_check/)
  })

  it('계산 참조 없는 Finding은 스키마가 막는다 (I-1)', async () => {
    await expect(
      pool.query(
        `INSERT INTO finding (run_id, indicator_key, confidence, narrative, caveats, computation_ids)
         VALUES ($1, 'y', '확정', '서술', '{주의}', '{}')`,
        [runId],
      ),
    ).rejects.toThrow(/finding_refs_check/)
  })

  it('등급 밖의 값은 스키마가 막는다', async () => {
    await expect(
      pool.query(
        `INSERT INTO finding (run_id, indicator_key, confidence, narrative, caveats, computation_ids)
         VALUES ($1, 'z', '확실', '서술', '{주의}', '{1}')`,
        [runId],
      ),
    ).rejects.toThrow(/finding_confidence_check/)
  })

  it('Finding을 고쳐 쓸 수 없다', async () => {
    await expect(pool.query(`UPDATE finding SET narrative = '조작'`)).rejects.toThrow(/불변/)
  })

  it('Finding이 하나도 없는 실행도 두 번 처리되지 않는다', async () => {
    // 표본이 없으면 전부 미보고다. finding만 세면 처리 여부를 알 수 없다.
    const empty = await runComputation(
      { start: '2019-01-01T00:00:00Z', end: '2019-02-01T00:00:00Z' },
      '2019-02-01T00:00:00Z',
      pool,
    )
    const first = await buildForRun(empty.runId, pool)
    expect(first.findings).toBe(0)
    expect(first.omissions).toBeGreaterThan(0)
    expect((await buildForRun(empty.runId, pool)).kind).toBe('unchanged')
  })

  it('보고하지 않은 지표는 이유와 함께 남는다', async () => {
    const { rows } = await pool.query<{ indicator_key: string; reason: string }>(
      'SELECT indicator_key, reason FROM finding_omission WHERE run_id = $1',
      [runId],
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r.reason).not.toBe('')
  })

  it('서술의 수치가 전부 실재하는 계산을 가리킨다', async () => {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM finding f
       WHERE NOT (f.computation_ids <@ (
         SELECT coalesce(array_agg(c.id), '{}') FROM computation c WHERE c.run_id = f.run_id
       ))`,
    )
    expect(Number(rows[0]!.n)).toBe(0)
  })

  it('그 실행이 참조한 지표 버전의 주의점을 쓴다 — 최신 버전이 아니다 (I-4)', async () => {
    const { rows } = await pool.query<{ ok: boolean }>(
      `SELECT bool_and(iv.caveats <@ f.caveats) AS ok
       FROM finding f
       JOIN computation c ON c.run_id = f.run_id AND c.indicator_key = f.indicator_key
       JOIN indicator_version iv
         ON iv.indicator_key = c.indicator_key AND iv.version = c.indicator_version`,
    )
    expect(rows[0]!.ok).toBe(true)
  })
})
