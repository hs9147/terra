import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import {
  currentVersion,
  definitionHash,
  driftedIndicators,
  register,
  registerAll,
  versionsOf,
} from '../src/infra/registry.js'
import { CATALOG, DEFERRED, type IndicatorDef } from '../src/core/indicators/catalog.js'
import { EVENT_TYPES } from '../src/core/contract/whitelist.js'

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

const sample: IndicatorDef = {
  key: 'test.sample',
  name: '표본',
  capital: '시험',
  definition: 'a / b',
  requiredEvents: ['society.party.transition'],
  minAggregation: 5,
  caveats: ['주의'],
}

describe('카탈로그 — 계약과의 정합', () => {
  it('필요 이벤트가 전부 계약에 있는 유형이다', () => {
    for (const def of CATALOG) {
      for (const type of def.requiredEvents) {
        expect(EVENT_TYPES, `${def.key} → ${type}`).toContain(type)
      }
    }
  })

  it('키가 중복되지 않는다', () => {
    const keys = CATALOG.map((d) => d.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('모든 지표에 주의점이 붙어 있다 (I-5)', () => {
    for (const def of CATALOG) {
      expect(def.caveats.length, def.key).toBeGreaterThan(0)
    }
  })

  it('사람에 관한 지표는 최소 집계 단위를 갖는다', () => {
    for (const def of CATALOG) {
      const systemMetric = def.capital === '시스템 건전성'
      expect(def.minAggregation, def.key).toBeGreaterThanOrEqual(systemMetric ? 1 : 5)
    }
  })

  it('저장소 집계가 필요한 지표는 초기 목록에 없다 — T-8이다', () => {
    const sources = CATALOG.flatMap((d) => d.requiredEvents)
    expect(sources.every((s) => s.startsWith('society.'))).toBe(true)
  })

  it('뺀 지표는 이유와 함께 남아 있다 — 빠뜨린 것과 구분한다', () => {
    expect(DEFERRED.length).toBeGreaterThan(0)
    for (const d of DEFERRED) {
      expect(d.reason, d.name).not.toBe('')
      // 무엇이 오면 등록되는지가 없으면 영구 보류와 구분되지 않는다.
      expect(d.awaiting, d.name).not.toBe('')
    }
  })

  it('검수 반려율이 등록됐다 — 전이 그래프가 왔기 때문이다 (R3-7)', () => {
    // 그래프 전에는 어떤 전이가 반려인지 몰라 DEFERRED에 있었다.
    expect(DEFERRED.map((d) => d.name)).not.toContain('검수 반려율')
    const def = CATALOG.find((d) => d.key === 'review.rejection_rate')!
    expect(def.definition).toContain('Delivered → Executing')
  })

  it('D-5 대기 항목은 4개 저장소 중 하나를 가리킨다', () => {
    const repos = ['a_guild', 'ethos', 'mentor', 'afo']
    const d5 = DEFERRED.filter((d) => d.awaiting.includes('(D-5)'))
    expect(d5.length).toBeGreaterThan(0)
    for (const d of d5) {
      expect(repos.some((r) => d.awaiting.includes(r)), d.name).toBe(true)
    }
  })
})

describe('자문 채택률 — 판정 규칙이 terra 밖에 있다', () => {
  const adoption = CATALOG.find((d) => d.key === 'consult.adoption_rate')!
  const usage = CATALOG.find((d) => d.key === 'consult.usage')!

  it('society 판정 규칙을 지표 정의의 일부로 담는다 (R-8)', () => {
    expect(adoption.upstreamRule).toBeDefined()
    expect(adoption.upstreamRule!.owner).toBe('society')
    expect(adoption.upstreamRule!.windowHours).toBe(72)
    expect(adoption.upstreamRule!.channels).toEqual(['C1'])
  })

  it('그 규칙이 실린 계약 버전에 묶인다', () => {
    expect(adoption.boundDataschema).toBe('society.event/1.0')
  })

  it('이용률은 계약에 묶이지 않는다 — 판정이 없다', () => {
    expect(usage.upstreamRule).toBeUndefined()
    expect(usage.boundDataschema).toBeUndefined()
  })

  it('이용률과 채택률의 범위가 다르다 — C1~C4 대 C1만', () => {
    expect(usage.definition).toContain('C1~C4')
    expect(adoption.definition).toContain('C1 채널만')
  })
})

describe('정의 해시', () => {
  it('표기가 바뀌어도 같은 해시다 — 이름은 계산에 영향을 주지 않는다', () => {
    expect(definitionHash({ ...sample, name: '다른 이름', capital: '다른 축' })).toBe(
      definitionHash(sample),
    )
  })

  it('최소 집계 단위가 바뀌면 다른 해시다', () => {
    expect(definitionHash({ ...sample, minAggregation: 10 })).not.toBe(definitionHash(sample))
  })

  it('주의점만 바뀌어도 다른 해시다 — 주의점은 그 실행이 어떻게 읽히는가의 일부다', () => {
    expect(definitionHash({ ...sample, caveats: ['다른 주의'] })).not.toBe(definitionHash(sample))
  })

  it('society 판정 규칙이 바뀌면 다른 해시다', () => {
    const a = CATALOG.find((d) => d.key === 'consult.adoption_rate')!
    const changed: IndicatorDef = {
      ...a,
      upstreamRule: { ...a.upstreamRule!, windowHours: 48 },
    }
    expect(definitionHash(changed)).not.toBe(definitionHash(a))
  })
})

describeDb('T-4 불변 버전', () => {
  it('같은 정의를 다시 등록해도 새 버전이 생기지 않는다', async () => {
    expect(await register(sample, pool)).toEqual({ kind: 'created', version: 1 })
    expect(await register(sample, pool)).toEqual({ kind: 'unchanged', version: 1 })
    expect(await versionsOf('test.sample', pool)).toHaveLength(1)
  })

  it('정의를 바꾸면 새 버전이 생기고 이전 버전은 그대로 남는다', async () => {
    const changed = { ...sample, definition: 'a / (b + c)', caveats: ['다른 주의'] }
    expect(await register(changed, pool)).toEqual({ kind: 'created', version: 2 })

    const versions = await versionsOf('test.sample', pool)
    expect(versions.map((v) => v.version)).toEqual([1, 2])
    // 과거 실행이 참조하는 정의가 바뀌면 I-4가 깨진다.
    expect(versions[0]!.definition).toBe('a / b')
    expect(versions[0]!.caveats).toEqual(['주의'])
    expect((await currentVersion('test.sample', pool))!.version).toBe(2)
  })

  it('기존 버전을 고칠 수 없다 — 스키마 수준에서 막힌다', async () => {
    await expect(
      pool.query(`UPDATE indicator_version SET definition = '조작' WHERE indicator_key = $1`, [
        'test.sample',
      ]),
    ).rejects.toThrow(/불변/)
  })

  it('기존 버전을 지울 수 없다 — 스키마 수준에서 막힌다', async () => {
    await expect(
      pool.query('DELETE FROM indicator_version WHERE indicator_key = $1', ['test.sample']),
    ).rejects.toThrow(/불변/)
  })
})

describeDb('초기 목록 등록', () => {
  it('카탈로그 전체가 v1으로 등록된다', async () => {
    const first = await registerAll(CATALOG, pool)
    expect([...first.values()].every((o) => o.kind === 'created')).toBe(true)

    // 다시 돌려도 판이 늘지 않는다 -- 기동마다 새 버전이 생기면 I-4가 무의미해진다.
    const again = await registerAll(CATALOG, pool)
    expect([...again.values()].every((o) => o.kind === 'unchanged' && o.version === 1)).toBe(true)
  })

  it('채택률 지표에 판정 규칙과 묶인 계약 버전이 저장된다', async () => {
    const row = (await currentVersion('consult.adoption_rate', pool))!
    expect(row.upstream_rule).toMatchObject({ owner: 'society', windowHours: 72 })
    expect(row.bound_dataschema).toBe('society.event/1.0')
  })
})

describeDb('계약 버전 드리프트', () => {
  it('계약이 올라갔는데 지표가 따라가지 않으면 걸린다', async () => {
    expect(await driftedIndicators(['society.event/1.0'], pool)).toHaveLength(0)

    // society가 판정 규칙을 바꿔 계약 버전을 올린 상황.
    const drifted = await driftedIndicators(['society.event/1.1'], pool)
    expect(drifted.map((r) => r.indicator_key)).toContain('consult.adoption_rate')
  })

  it('지표가 새 계약 버전으로 갱신되면 해소된다', async () => {
    const a = CATALOG.find((d) => d.key === 'consult.adoption_rate')!
    const bumped: IndicatorDef = {
      ...a,
      upstreamRule: { ...a.upstreamRule!, windowHours: 48 },
      boundDataschema: 'society.event/1.1',
    }
    expect((await register(bumped, pool)).kind).toBe('created')
    expect(await driftedIndicators(['society.event/1.1'], pool)).toHaveLength(0)

    // 이전 버전은 남아 있다 -- 그때의 실행은 그때의 규칙으로 읽힌다.
    const versions = await versionsOf('consult.adoption_rate', pool)
    expect(versions).toHaveLength(2)
    expect(versions[0]!.bound_dataschema).toBe('society.event/1.0')
    expect(versions[0]!.upstream_rule).toMatchObject({ windowHours: 72 })
  })
})
