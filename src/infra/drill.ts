import { readFileSync } from 'node:fs'
import { payloadHash } from '../core/contract/hash.js'
import { CATALOG, type IndicatorDef } from '../core/indicators/catalog.js'
import { closeDb, db } from './db.js'
import { definitionHash, registerAll } from './registry.js'
import { storeEnvelope, type StoredEnvelope } from './store.js'

/**
 * 백업·복구 리허설의 판정부 — **`G-2`(`CS-5`)**.
 *
 * **재초기화는 백업이 아니다.** 빈 데이터에서 스키마가 다시 서는 것과 찍힌
 * 데이터가 그대로 돌아오는 것은 다른 관측이다. 여기서 보는 것은 뒤쪽이고,
 * **terra에는 복호화할 키가 없으므로 판정 축이 해시 재현이다**(ethos·mentor는
 * 평문이 나오는가를 본다 — 그쪽 드릴을 베끼면 검사할 것이 없는 절차가 된다).
 *
 *   drill seed            정의를 등록하고 봉투 1건을 넣은 뒤 스냅샷을 낸다
 *   drill verify <파일>   복구본이 그 스냅샷을 재현하는지 본다
 *
 * 발신은 **`+test` 봉투**다(5차 답변 R5-1) — 드릴이 남긴 행이 계산 입력이
 * 되지 않는다. 저장은 되므로 복구 대상에는 그대로 든다.
 */

const DRILL_DATA = {
  partyPid: 'PARTYAAAA234567BCDEFGHJKLM',
  from: 'Recruiting',
  to: 'Contracting',
  roleCount: 3,
  evidenceAttached: false,
} as const

/**
 * 드릴 봉투. **`contentHash`를 페이로드에서 계산한다** — 상수로 박으면 복구가
 * 값을 망가뜨려도 해시는 멀쩡해서 판정이 통과한다.
 */
const DRILL_ENVELOPE: StoredEnvelope = {
  eventId: '0192a1b2-c3d4-7e5f-8a9b-00000000d001',
  publisher: 'society',
  contentHash: payloadHash(DRILL_DATA),
  occurredAt: '2026-08-05T09:00:00Z',
  dataschema: 'society.event/1.0+test',
  isTest: true,
  metric: 'society.party.transition',
  value: DRILL_DATA,
  partyPid: DRILL_DATA.partyPid,
  participantPid: null,
}

type VersionRow = { indicator_key: string; version: number; definition_hash: string }

async function snapshot(): Promise<VersionRow[]> {
  const { rows } = await db().query<VersionRow>(
    `SELECT indicator_key, version, definition_hash FROM indicator_version
     ORDER BY indicator_key, version`,
  )
  return rows
}

type StoredDef = {
  indicator_key: string
  version: number
  definition: string
  required_events: string[]
  min_aggregation: number
  caveats: string[]
  upstream_rule: unknown
  bound_dataschema: string | null
  definition_hash: string
}

/**
 * 저장된 행이 **자기 해시를 다시 낳는지** 본다.
 *
 * 카탈로그로 다시 등록해 보는 것만으로는 부족하다 — 그 조회는
 * `(indicator_key, definition_hash)`로 걸리므로, **`caveats`가 유실됐는데
 * `definition_hash` 열은 멀쩡한 복구본**은 조용히 통과한다. 그러면 과거 실행이
 * 가리키는 정의의 내용만 바뀌어 있고, 그것이 바로 `I-4`가 금지하는 소급
 * 재해석이다. 해시의 재료를 행에서 읽어 다시 해시하는 것만이 그것을 잡는다.
 */
async function rehashMismatches(): Promise<string[]> {
  const { rows } = await db().query<StoredDef>(
    `SELECT indicator_key, version, definition, required_events, min_aggregation,
            caveats, upstream_rule, bound_dataschema, definition_hash
     FROM indicator_version ORDER BY indicator_key, version`,
  )
  const bad: string[] = []
  for (const r of rows) {
    const recomputed = definitionHash({
      definition: r.definition,
      requiredEvents: r.required_events,
      minAggregation: r.min_aggregation,
      caveats: r.caveats,
      upstreamRule: (r.upstream_rule ?? undefined) as IndicatorDef['upstreamRule'],
      boundDataschema: r.bound_dataschema ?? undefined,
    } as IndicatorDef)
    if (recomputed !== r.definition_hash) bad.push(`${r.indicator_key}@${r.version}`)
  }
  return bad
}

async function seed(): Promise<void> {
  await registerAll(CATALOG)

  const outcome = await storeEnvelope(DRILL_ENVELOPE)
  if (outcome.kind !== 'stored' && outcome.kind !== 'duplicate') {
    fail(`드릴 봉투를 넣지 못했다: ${outcome.kind}`)
  }

  const rows = await snapshot()
  if (rows.length === 0) fail('지표 정의가 하나도 등록되지 않았다')
  process.stdout.write(`${JSON.stringify(rows)}\n`)
  console.error(`정의 ${rows.length}건 · 드릴 봉투 ${outcome.kind}`)
}

async function verify(beforePath: string): Promise<void> {
  const before = JSON.parse(readFileSync(beforePath, 'utf8')) as VersionRow[]

  // ① definitionHash 재현.
  //
  // 같은 카탈로그를 다시 등록해 본다. caveats나 upstream_rule이 복구에서
  // 유실·재정렬됐으면 해시가 달라지고 **새 버전이 선다** -- 그러면 과거 실행이
  // 참조하던 정의가 바뀌고 I-4가 그 자리에서 깨진다.
  const outcomes = await registerAll(CATALOG)
  const created = [...outcomes].filter(([, o]) => o.kind === 'created').map(([k]) => k)
  if (created.length > 0) {
    fail(`복구 뒤 정의가 새 버전을 만들었다 — definitionHash가 재현되지 않았다: ${created.join(', ')}`)
  }

  const after = await snapshot()
  if (JSON.stringify(after) !== JSON.stringify(before)) {
    fail(`정의 스냅샷이 다르다 — 복구 전 ${before.length}건, 복구 후 ${after.length}건`)
  }

  // 위 둘은 `definition_hash` 열이 그대로인지만 본다. 그 열이 가리키는 **내용**이
  // 그대로인지는 다시 해시해야 알 수 있다.
  const bad = await rehashMismatches()
  if (bad.length > 0) {
    fail(`저장된 정의가 자기 해시를 재현하지 못한다 — 내용이 바뀌었다: ${bad.join(', ')}`)
  }
  console.error(`\u2460 definitionHash 재현 — 정의 ${after.length}건, 재해시 일치`)

  // ② 같은 event_id 재전송.
  //
  // **`duplicate`여야 한다.** `stored`면 UNIQUE가 복구본에 따라오지 않은 것이고,
  // `hash_mismatch`면 content_hash가 유실된 것이다. 후자를 그냥 두면 society에
  // "봉투 id가 페이로드 불변 참조라는 전제가 깨졌다"고 알리는 경로가 켜져
  // **복구 실수가 society의 결함으로 오인된다.**
  // 제약이 통째로 안 돌아왔으면 INSERT가 던진다 -- 그 예외를 그대로 흘리면
  // 스택 추적만 남고 무엇이 빠졌는지가 안 보인다.
  const again = await storeEnvelope(DRILL_ENVELOPE).catch((err: unknown) => {
    fail(`재전송이 저장 단계에서 실패했다 — 제약이 복구되지 않았다: ${String(err)}`)
  })
  if (again.kind !== 'duplicate') {
    fail(
      again.kind === 'stored'
        ? '같은 event_id가 다시 저장됐다 — UNIQUE 제약이 복구본에 없다'
        : 'content_hash가 복구되지 않았다 — 정상 재전송이 hash_mismatch로 떨어진다',
    )
  }
  console.error('② 같은 event_id 재전송 — duplicate')
}

function fail(message: string): never {
  console.error(`실패: ${message}`)
  process.exit(1)
}

const [command, arg] = process.argv.slice(2)
if (command === 'seed') {
  await seed()
} else if (command === 'verify') {
  if (!arg) fail('사용법: drill verify <복구 전 스냅샷 파일>')
  await verify(arg)
} else {
  console.error('사용법: drill seed | drill verify <파일>')
  process.exit(2)
}
await closeDb()
