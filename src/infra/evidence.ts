import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { closeDb, db, type Db } from './db.js'

/**
 * 수신 증적 조회 — **읽기 전용.**
 *
 * IR-1 완료 기준 ②("저장 1건, 출처 연결 확인")의 증거를 재현 가능하게 낸다.
 * society 쪽은 발신을 `pnpm rehearsal`로 남겼는데 **수신 측 증거는 사람이
 * `psql`을 치는 상태**였다 — 한쪽만 재현 가능하면 절반만 재현 가능하다
 * (5차 답변 R5-4).
 *
 * **발신하지 않는다.** 발신은 society 몫이다. 이 도구는 도착한 것을 보여 줄 뿐이다.
 */

export type Evidence = {
  stored: Array<{
    eventId: string
    publisher: string
    kind: string
    contentHash: string
    dataschema: string
    isTest: boolean
    metric: string
    sourceLinked: boolean
  }>
  rejected: Array<{
    envelopeId: string | null
    code: string
    fields: string[]
    isTest: boolean
  }>
  /** 출처 없는 관측치가 스키마에서 막히는지 — 주장이 아니라 실행으로 보인다. */
  sourceRequired: { blocked: boolean; error: string }
}

export async function collect(pool: Db = db()): Promise<Evidence> {
  const stored = await pool.query<{
    event_id: string
    publisher: string
    kind: string
    content_hash: string
    dataschema: string
    is_test: boolean
    metric: string
    source_linked: boolean
  }>(
    `SELECT s.event_id, s.publisher, s.kind::text AS kind, s.content_hash,
            s.dataschema, s.is_test, o.metric, o.source_id IS NOT NULL AS source_linked
     FROM observation o JOIN source s ON s.id = o.source_id
     ORDER BY s.id`,
  )

  const rejected = await pool.query<{
    envelope_id: string | null
    code: string
    fields: string[]
    is_test: boolean
  }>('SELECT envelope_id, code, fields, is_test FROM rejection ORDER BY id')

  return {
    stored: stored.rows.map((r) => ({
      eventId: r.event_id,
      publisher: r.publisher,
      kind: r.kind,
      contentHash: r.content_hash,
      dataschema: r.dataschema,
      isTest: r.is_test,
      metric: r.metric,
      sourceLinked: r.source_linked,
    })),
    rejected: rejected.rows.map((r) => ({
      envelopeId: r.envelope_id,
      code: r.code,
      fields: r.fields,
      isTest: r.is_test,
    })),
    sourceRequired: await probeSourceRequired(pool),
  }
}

/**
 * I-2가 스키마 강제임을 실행으로 보인다.
 *
 * 삽입을 시도하되 **반드시 되돌린다** — 이 도구는 읽기 전용이고, 성공하는
 * 경우에도 아무것도 남기지 않는다. 성공하면 그것이 곧 결함 보고다.
 */
async function probeSourceRequired(pool: Db): Promise<Evidence['sourceRequired']> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `INSERT INTO observation (source_id, metric, occurred_at, value)
       VALUES (NULL, 'evidence.probe', now(), '{}'::jsonb)`,
    )
    return { blocked: false, error: '막히지 않았다 — I-2가 스키마에서 강제되지 않는다' }
  } catch (err) {
    return { blocked: true, error: (err as Error).message }
  } finally {
    await client.query('ROLLBACK').catch(() => {})
    client.release()
  }
}

export function format(e: Evidence): string {
  const lines: string[] = []

  lines.push('── 저장된 관측치 (OBSERVATION → SOURCE)')
  if (e.stored.length === 0) lines.push('  (없음)')
  for (const s of e.stored) {
    lines.push(
      `  ${s.eventId}  ${s.publisher}/${s.kind}  hash=${s.contentHash.slice(0, 12)}` +
        `  ${s.metric}  source_linked=${s.sourceLinked}` +
        `  ${s.isTest ? `TEST(${s.dataschema})` : s.dataschema}`,
    )
  }

  lines.push('', '── 거부 기록 (페이로드 없음 — 필드명만)')
  if (e.rejected.length === 0) lines.push('  (없음)')
  for (const r of e.rejected) {
    lines.push(
      `  ${r.envelopeId ?? '(id 없음)'}  ${r.code}  {${r.fields.join(', ')}}${r.isTest ? '  TEST' : ''}`,
    )
  }

  lines.push('', '── 출처 없는 관측치 (I-2 스키마 강제)')
  lines.push(`  ${e.sourceRequired.blocked ? '막힘' : '막히지 않음 ← 결함'}: ${e.sourceRequired.error}`)

  const real = e.stored.filter((s) => !s.isTest).length
  const test = e.stored.length - real
  lines.push('', `── 요약: 실데이터 ${real}건 · 테스트 발신 ${test}건 · 거부 ${e.rejected.length}건`)
  lines.push('  테스트 발신은 저장되되 계산 입력에서 빠진다 (5차 답변 R5-1).')

  return lines.join('\n')
}

const isEntry =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isEntry) {
  console.log(format(await collect()))
  await closeDb()
}
