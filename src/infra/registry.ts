import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { payloadHash } from '../core/contract/hash.js'
import { CATALOG, type IndicatorDef } from '../core/indicators/catalog.js'
import { closeDb, db, type Db } from './db.js'

export type IndicatorVersionRow = {
  indicator_key: string
  version: number
  definition: string
  required_events: string[]
  min_aggregation: number
  caveats: string[]
  upstream_rule: Record<string, unknown> | null
  bound_dataschema: string | null
  definition_hash: string
}

/**
 * 정의 해시.
 *
 * 이름·자본 축은 표기이므로 뺀다 — 표기가 바뀌었다고 과거 실행의 해석이
 * 달라지지는 않는다.
 *
 * **주의점(`caveats`)은 넣는다.** I-5가 Finding에 주의점을 반드시 붙이라고
 * 하므로 주의점은 그 실행이 어떻게 읽혀야 하는지의 일부다. 주의점이 바뀌었는데
 * 같은 버전이면 과거 실행이 새 주의점으로 읽히게 되고, 그것이 I-4가 금지하는
 * 소급 재해석이다.
 */
export function definitionHash(def: IndicatorDef): string {
  return payloadHash({
    definition: def.definition,
    requiredEvents: [...def.requiredEvents].sort(),
    minAggregation: def.minAggregation,
    caveats: def.caveats,
    upstreamRule: def.upstreamRule ?? null,
    boundDataschema: def.boundDataschema ?? null,
  })
}

export type RegisterOutcome =
  | { kind: 'created'; version: number }
  | { kind: 'unchanged'; version: number }

/**
 * 지표 등록.
 *
 * 같은 정의면 아무것도 만들지 않는다. 정의가 달라지면 **새 버전**이 생기고
 * 이전 버전 행은 그대로 남는다 — 과거 실행이 참조하는 정의가 바뀌면
 * I-4(소급 재해석 금지)가 깨진다.
 */
export async function register(def: IndicatorDef, pool: Db = db()): Promise<RegisterOutcome> {
  const hash = definitionHash(def)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    await client.query(
      `INSERT INTO indicator (key, name, capital) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING`,
      [def.key, def.name, def.capital],
    )

    const existing = await client.query<{ version: number }>(
      'SELECT version FROM indicator_version WHERE indicator_key = $1 AND definition_hash = $2',
      [def.key, hash],
    )
    if (existing.rows.length > 0) {
      await client.query('COMMIT')
      return { kind: 'unchanged', version: existing.rows[0]!.version }
    }

    const next = await client.query<{ next: number }>(
      'SELECT coalesce(max(version), 0) + 1 AS next FROM indicator_version WHERE indicator_key = $1',
      [def.key],
    )
    const version = next.rows[0]!.next

    await client.query(
      `INSERT INTO indicator_version
         (indicator_key, version, definition, required_events, min_aggregation,
          caveats, upstream_rule, bound_dataschema, definition_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        def.key,
        version,
        def.definition,
        def.requiredEvents,
        def.minAggregation,
        def.caveats,
        def.upstreamRule ? JSON.stringify(def.upstreamRule) : null,
        def.boundDataschema ?? null,
        hash,
      ],
    )

    await client.query('COMMIT')
    return { kind: 'created', version }
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}

export async function registerAll(
  defs: IndicatorDef[],
  pool: Db = db(),
): Promise<Map<string, RegisterOutcome>> {
  const out = new Map<string, RegisterOutcome>()
  for (const def of defs) out.set(def.key, await register(def, pool))
  return out
}

/** 지표의 현재(최신) 버전. 계산은 실행 시점의 이 버전을 고정해 쓴다. */
export async function currentVersion(
  key: string,
  pool: Db = db(),
): Promise<IndicatorVersionRow | null> {
  const { rows } = await pool.query<IndicatorVersionRow>(
    `SELECT indicator_key, version, definition, required_events, min_aggregation,
            caveats, upstream_rule, bound_dataschema, definition_hash
     FROM indicator_version WHERE indicator_key = $1
     ORDER BY version DESC LIMIT 1`,
    [key],
  )
  return rows[0] ?? null
}

export async function versionsOf(key: string, pool: Db = db()): Promise<IndicatorVersionRow[]> {
  const { rows } = await pool.query<IndicatorVersionRow>(
    `SELECT indicator_key, version, definition, required_events, min_aggregation,
            caveats, upstream_rule, bound_dataschema, definition_hash
     FROM indicator_version WHERE indicator_key = $1 ORDER BY version`,
    [key],
  )
  return rows
}

/**
 * 계약 버전에 묶인 지표 중, 현재 알려진 계약 집합에 없는 것.
 *
 * 판정 규칙이 terra 밖에 있는 지표는 계약 버전에 묶인다. society가 계약을
 * 올렸는데 지표가 따라가지 않았다면 **그 지표는 지금 자기가 무엇을 세는지
 * 모르는 상태다.** 계산 전에 걸러야 한다.
 */
export async function driftedIndicators(
  knownDataschemas: readonly string[],
  pool: Db = db(),
): Promise<IndicatorVersionRow[]> {
  const { rows } = await pool.query<IndicatorVersionRow>(
    `SELECT DISTINCT ON (indicator_key)
            indicator_key, version, definition, required_events, min_aggregation,
            caveats, upstream_rule, bound_dataschema, definition_hash
     FROM indicator_version
     WHERE bound_dataschema IS NOT NULL
     ORDER BY indicator_key, version DESC`,
  )
  return rows.filter((r) => !knownDataschemas.includes(r.bound_dataschema!))
}

const isEntry =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isEntry) {
  const outcome = await registerAll(CATALOG)
  const created = [...outcome].filter(([, o]) => o.kind === 'created')
  console.log(
    created.length
      ? `등록: ${created.map(([k, o]) => `${k} v${o.version}`).join(', ')}`
      : `변경 없음 (지표 ${outcome.size}건)`,
  )
  await closeDb()
}
