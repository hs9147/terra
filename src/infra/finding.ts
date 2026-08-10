import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import {
  buildFindings,
  type ComputationRow,
  type IndicatorMeta,
  type RunMeta,
} from '../core/finding/build.js'
import { closeDb, db, type Db } from './db.js'

export type BuildOutcome = {
  kind: 'created' | 'unchanged'
  findings: number
  omissions: number
  confidences: Record<string, number>
}

/**
 * 실행 하나의 Finding을 만든다.
 *
 * 이미 만들어진 실행이면 다시 만들지 않는다 — Finding은 불변이고, 게시된 뒤
 * 서술이 바뀌면 `DELIVERY`와 어긋난다.
 */
export async function buildForRun(runId: string, pool: Db = db()): Promise<BuildOutcome> {
  // 두 테이블을 다 본다. **Finding이 하나도 없고 미보고만 남는 실행이 있다** —
  // 표본이 최소 집계 단위에 못 미치면 그렇게 된다. finding만 세면 그 실행은
  // 매번 처리되지 않은 것으로 보이고 미보고 삽입이 충돌한다.
  const existing = await pool.query<{ n: string }>(
    `SELECT (SELECT count(*) FROM finding WHERE run_id = $1)
          + (SELECT count(*) FROM finding_omission WHERE run_id = $1) AS n`,
    [runId],
  )
  if (Number(existing.rows[0]!.n) > 0) {
    return { ...(await summarize(runId, pool)), kind: 'unchanged' }
  }

  const run = await loadRun(runId, pool)
  const computations = await loadComputations(runId, pool)
  const metas = await loadMetas(computations, pool)

  const { findings, omissions } = buildFindings(computations, metas, run)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    for (const f of findings) {
      await client.query(
        `INSERT INTO finding
           (run_id, indicator_key, confidence, narrative, caveats, computation_ids, suppressed_buckets)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          runId,
          f.indicatorKey,
          f.confidence,
          f.narrative,
          f.caveats,
          f.computationIds,
          f.suppressedBuckets,
        ],
      )
    }
    for (const o of omissions) {
      await client.query(
        'INSERT INTO finding_omission (run_id, indicator_key, reason) VALUES ($1, $2, $3)',
        [runId, o.indicatorKey, o.reason],
      )
    }
    await client.query('COMMIT')
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }

  return { ...(await summarize(runId, pool)), kind: 'created' }
}

async function summarize(runId: string, pool: Db): Promise<Omit<BuildOutcome, 'kind'>> {
  const f = await pool.query<{ confidence: string; n: string }>(
    'SELECT confidence, count(*) AS n FROM finding WHERE run_id = $1 GROUP BY confidence',
    [runId],
  )
  const o = await pool.query<{ n: string }>(
    'SELECT count(*) AS n FROM finding_omission WHERE run_id = $1',
    [runId],
  )
  return {
    findings: f.rows.reduce((s, r) => s + Number(r.n), 0),
    omissions: Number(o.rows[0]!.n),
    confidences: Object.fromEntries(f.rows.map((r) => [r.confidence, Number(r.n)])),
  }
}

async function loadRun(runId: string, pool: Db): Promise<RunMeta> {
  const { rows } = await pool.query<{
    period_start: Date
    late_arrival_count: number
    previous_run_hash: string | null
  }>(
    `SELECT r.period_start, r.late_arrival_count, p.run_hash AS previous_run_hash
     FROM computation_run r LEFT JOIN computation_run p ON p.id = r.previous_run_id
     WHERE r.id = $1`,
    [runId],
  )
  const row = rows[0]
  if (!row) throw new Error(`실행을 찾지 못했다: ${runId}`)
  return {
    // 기간 표기는 시작 월이다. 서술의 토큰으로만 들어간다.
    periodLabel: row.period_start.toISOString().slice(0, 7),
    lateArrivalCount: row.late_arrival_count,
    previousRunHash: row.previous_run_hash,
  }
}

async function loadComputations(runId: string, pool: Db): Promise<ComputationRow[]> {
  const { rows } = await pool.query<{
    id: string
    indicator_key: string
    indicator_version: number
    value: Record<string, unknown>
    input_count: number
  }>(
    `SELECT id, indicator_key, indicator_version, value, input_count
     FROM computation WHERE run_id = $1 ORDER BY indicator_key`,
    [runId],
  )
  return rows.map((r) => ({
    id: r.id,
    indicatorKey: r.indicator_key,
    version: r.indicator_version,
    value: r.value,
    inputCount: r.input_count,
  }))
}

/** 그 실행이 실제로 참조한 지표 버전의 주의점을 쓴다 — 최신 버전이 아니다(I-4). */
async function loadMetas(computations: ComputationRow[], pool: Db): Promise<IndicatorMeta[]> {
  if (computations.length === 0) return []
  const keys = computations.map((c) => c.indicatorKey)
  const versions = computations.map((c) => c.version)

  const { rows } = await pool.query<{
    indicator_key: string
    min_aggregation: number
    caveats: string[]
    upstream_rule: unknown
  }>(
    `SELECT iv.indicator_key, iv.min_aggregation, iv.caveats, iv.upstream_rule
     FROM indicator_version iv
     JOIN unnest($1::text[], $2::int[]) AS want(key, version)
       ON iv.indicator_key = want.key AND iv.version = want.version`,
    [keys, versions],
  )
  return rows.map((r) => ({
    key: r.indicator_key,
    minAggregation: r.min_aggregation,
    caveats: r.caveats,
    hasUpstreamRule: r.upstream_rule !== null,
  }))
}

const isEntry =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isEntry) {
  const runId = process.argv[2]
  if (!runId) {
    console.error('사용법: finding <runId>')
    process.exit(2)
  }
  const out = await buildForRun(runId)
  console.log(
    `${out.kind} run=${runId} finding=${out.findings} 미보고=${out.omissions} ` +
      `등급=${JSON.stringify(out.confidences)}`,
  )
  await closeDb()
}
