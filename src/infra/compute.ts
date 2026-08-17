import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { compute, COMPUTABLE, type EngineInput, type Period } from '../core/compute/indicators.js'
import { runHash, snapshotOf, type InputSnapshot } from '../core/compute/run.js'
import { closeDb, db, type Db } from './db.js'

export type RunResult = {
  /** 같은 입력·같은 지표 버전이면 새 실행을 만들지 않고 기존 실행을 돌려준다. */
  kind: 'created' | 'unchanged'
  runId: string
  runHash: string
  snapshot: InputSnapshot
  previousRunId: string | null
  lateArrivalCount: number
  computed: Array<{ key: string; version: number; inputCount: number }>
}

/**
 * 주기 실행.
 *
 * **계산은 terra 내부의 주기 실행으로만 일어난다.** A2A skill로 노출하지 않는다 —
 * 밖에서 실행을 유발할 수 있게 되면 I-3의 실행 이력이 남의 요청에 좌우된다.
 */
export async function runComputation(
  period: Period,
  watermark: string,
  pool: Db = db(),
): Promise<RunResult> {
  const input = await loadInput(period, watermark, pool)
  const snapshot = snapshotOf(input.entries, input.rejectionIds, watermark)

  const versions = await currentVersions(pool)
  // Registry에 있고 실행도 있는 지표만 돈다. 정의만 있고 실행이 없는 지표에
  // 0을 채워 넣지 않는다 -- 계산하지 않은 것과 0인 것은 다르다.
  const keys = COMPUTABLE.filter((k) => versions[k] !== undefined).sort()
  const indicatorVersions = Object.fromEntries(keys.map((k) => [k, versions[k]!]))
  const hash = runHash({ period, snapshot, indicatorVersions })

  // 같은 입력을 다시 돌리면 같은 실행이다. 행을 하나 더 만들면 같은 기간의
  // 리포트가 둘이 되고, 그것이 D-7이 재계산을 금지한 이유다.
  const existing = await runByHash(period, hash, pool)
  if (existing) return { ...existing, kind: 'unchanged', runHash: hash, snapshot }

  const previous = await previousRun(period, pool)
  const lateArrivalCount = previous ? await countLateArrivals(previous, pool) : 0

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const run = await client.query<{ id: string }>(
      `INSERT INTO computation_run
         (period_start, period_end, watermark, run_hash, input_snapshot,
          previous_run_id, late_arrival_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        period.start,
        period.end,
        watermark,
        hash,
        JSON.stringify(snapshot),
        previous?.id ?? null,
        lateArrivalCount,
      ],
    )
    const runId = run.rows[0]!.id

    const computed: RunResult['computed'] = []
    for (const key of keys) {
      const result = compute(key, input.engine, period)
      if (!result) continue
      await client.query(
        `INSERT INTO computation (run_id, indicator_key, indicator_version, value, input_count)
         VALUES ($1, $2, $3, $4, $5)`,
        [runId, key, versions[key]!, JSON.stringify(result.value), result.inputCount],
      )
      computed.push({ key, version: versions[key]!, inputCount: result.inputCount })
    }

    await client.query('COMMIT')
    return {
      kind: 'created',
      runId,
      runHash: hash,
      snapshot,
      previousRunId: previous?.id ?? null,
      lateArrivalCount,
      computed,
    }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

/**
 * 마감 시각까지의 입력. 기간 밖도 싣는다 — 뒤를 돌아보는 지표가 있다.
 *
 * **테스트·심사 발신은 빠진다**(5차 답변 R5-1). 스냅샷 신원에서도 빠져야
 * 리허설 한 번이 `runHash`를 흔들지 않는다 — 그러면 같은 실데이터의 재실행이
 * 다른 실행이 된다.
 *
 * **자문 계열만 마감이 `W+72h`다**(3차 답변 R3-1). C1은 판정 후 발신되므로
 * 봉투 `time`이 자문보다 72시간 뒤다 — `W`로 자르면 기간 끝자락의 자문이
 * 통째로 빠진다. 모든 consult가 균일하게 지연되므로 흡수가 성립한다.
 *
 * **이 72시간은 society의 판정 규칙 값이고 terra는 그것을 버전으로 알 수 없다**
 * (8차 질의 `R8-1`). 2차 답변 R-8은 *"규칙을 바꾸면 `dataschema`를 올린다"*를
 * 계약으로 뒀으나 6차 답변 R6-2가 *"봉투 구조가 바뀔 때만 오른다"*로 정했고,
 * **시간 창 변경은 봉투도 필드도 바꾸지 않는다.** 값이 바뀌면 이 상수는 조용히
 * 틀리고 지표 버전도 그대로 남는다 — 회신 전까지 그 사실을 여기 적어 둔다.
 */
async function loadInput(
  period: Period,
  watermark: string,
  pool: Db,
): Promise<{
  engine: EngineInput
  entries: Array<{ eventId: string; contentHash: string }>
  rejectionIds: Array<{ id: string; code: string }>
}> {
  const obs = await pool.query<{
    metric: string
    occurred_at: Date
    value: Record<string, unknown>
    party_pid: string | null
    participant_pid: string | null
    event_id: string
    content_hash: string
    lag_seconds: string
  }>(
    `SELECT o.metric, o.occurred_at, o.value, o.party_pid, o.participant_pid,
            s.event_id, s.content_hash,
            EXTRACT(EPOCH FROM (s.received_at - o.occurred_at)) AS lag_seconds
     FROM observation o JOIN source s ON s.id = o.source_id
     WHERE NOT s.is_test
       AND (o.occurred_at <= $1
            OR (o.metric = 'society.agent.consult'
                AND o.occurred_at <= $1::timestamptz + interval '72 hours'))
     ORDER BY s.event_id`,
    [watermark],
  )

  const rejections = await pool.query<{ id: string; code: string; received_at: Date }>(
    'SELECT id, code, received_at FROM rejection WHERE received_at < $1 AND NOT is_test ORDER BY id',
    [period.end],
  )

  const rows = obs.rows
  return {
    engine: {
      observations: rows.map((r) => ({
        metric: r.metric,
        occurredAt: r.occurred_at.toISOString(),
        value: r.value,
        partyPid: r.party_pid,
        participantPid: r.participant_pid,
      })),
      lagSeconds: rows
        .filter((r) => {
          const t = r.occurred_at.toISOString()
          return t >= period.start && t < period.end
        })
        .map((r) => Number(r.lag_seconds)),
      rejections: rejections.rows.map((r) => ({
        code: r.code,
        receivedAt: r.received_at.toISOString(),
      })),
    },
    entries: rows.map((r) => ({ eventId: r.event_id, contentHash: r.content_hash })),
    rejectionIds: rejections.rows.map((r) => ({ id: r.id, code: r.code })),
  }
}

async function currentVersions(pool: Db): Promise<Record<string, number>> {
  const { rows } = await pool.query<{ indicator_key: string; version: number }>(
    `SELECT DISTINCT ON (indicator_key) indicator_key, version
     FROM indicator_version ORDER BY indicator_key, version DESC`,
  )
  return Object.fromEntries(rows.map((r) => [r.indicator_key, r.version]))
}

/** 같은 기간·같은 `runHash`의 실행. 있으면 그것이 답이다. */
async function runByHash(
  period: Period,
  hash: string,
  pool: Db,
): Promise<Omit<RunResult, 'kind' | 'runHash' | 'snapshot'> | null> {
  const { rows } = await pool.query<{
    id: string
    previous_run_id: string | null
    late_arrival_count: number
  }>(
    `SELECT id, previous_run_id, late_arrival_count FROM computation_run
     WHERE period_start = $1 AND period_end = $2 AND run_hash = $3`,
    [period.start, period.end, hash],
  )
  const row = rows[0]
  if (!row) return null

  const computed = await pool.query<{
    indicator_key: string
    indicator_version: number
    input_count: number
  }>(
    `SELECT indicator_key, indicator_version, input_count FROM computation
     WHERE run_id = $1 ORDER BY indicator_key`,
    [row.id],
  )
  return {
    runId: row.id,
    previousRunId: row.previous_run_id,
    lateArrivalCount: row.late_arrival_count,
    computed: computed.rows.map((c) => ({
      key: c.indicator_key,
      version: c.indicator_version,
      inputCount: c.input_count,
    })),
  }
}

type PreviousRun = { id: string; watermark: Date; created_at: Date }

/** 같은 기간의 직전 실행. 정정 이력이 여기에 걸린다. */
async function previousRun(period: Period, pool: Db): Promise<PreviousRun | null> {
  const { rows } = await pool.query<PreviousRun>(
    `SELECT id, watermark, created_at FROM computation_run
     WHERE period_start = $1 AND period_end = $2
     ORDER BY id DESC LIMIT 1`,
    [period.start, period.end],
  )
  return rows[0] ?? null
}

/**
 * 지연 도착분.
 *
 * 이전 실행의 마감 안에 드는 `time`인데 그 실행 **뒤에** 도착한 것들이다.
 * 이전 실행은 이것들을 보지 못했고, **다시 계산하지 않는다.**
 */
async function countLateArrivals(previous: PreviousRun, pool: Db): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM observation o JOIN source s ON s.id = o.source_id
     WHERE o.occurred_at <= $1 AND s.received_at > $2 AND NOT s.is_test`,
    [previous.watermark, previous.created_at],
  )
  return Number(rows[0]!.n)
}

const isEntry =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isEntry) {
  // 주기 실행의 진입점. 기간과 마감은 밖에서 준다 -- 코어가 시계를 읽으면
  // 같은 입력에 같은 결과라는 보장이 깨진다.
  const [start, end, watermark] = process.argv.slice(2)
  if (!start || !end) {
    console.error('사용법: compute <periodStart> <periodEnd> [watermark=periodEnd]')
    process.exit(2)
  }
  const result = await runComputation({ start, end }, watermark ?? end)
  console.log(
    `${result.kind} run=${result.runId} hash=${result.runHash.slice(0, 12)} ` +
      `지표=${result.computed.length} 지연도착=${result.lateArrivalCount}`,
  )
  await closeDb()
}
