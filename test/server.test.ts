import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { migrate } from '../src/infra/migrate.js'
import { NORMAL } from './fixtures.js'

const url = process.env.DATABASE_URL
const describeDb = url ? describe : describe.skip

const TOKEN = 'test-token'
let server: Server
let base: string
let pool: pg.Pool

beforeAll(async () => {
  if (!url) return
  pool = new pg.Pool({ connectionString: url })
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await migrate(pool)

  process.env.TERRA_INGEST_TOKENS = TOKEN
  const { app } = await import('../src/server/index.js')
  server = app
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  if (typeof addr === 'object' && addr) base = `http://127.0.0.1:${addr.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()))
  await pool?.end()
})

function rpc(envelope: unknown, token: string | null = TOKEN) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (token) headers['authorization'] = `Bearer ${token}`
  return fetch(`${base}/a2a`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'message/send',
      params: {
        message: { role: 'user', messageId: 'm1', parts: [{ kind: 'data', data: envelope }] },
      },
    }),
  }).then((r) => r.json() as Promise<Record<string, any>>)
}

describeDb('A2A 서버', () => {
  it('V1 — 카드가 인증 없이 200으로 읽히고 캐시가 짧다', async () => {
    const res = await fetch(`${base}/.well-known/agent-card.json`)
    expect(res.status).toBe(200)
    // 프로브가 주기적으로 읽는다.
    expect(res.headers.get('cache-control')).toBe('no-cache')

    const card = await res.json()
    expect(card.protocolVersion).toBe('1.0.1')
    expect(card.capabilities.extensions[0].params.name).toBe('terra.observer.v1')
    expect(card.skills).toHaveLength(1)
  })

  it('V8 — 모든 skill이 kind 하나와 chofam:scope/party를 함께 단다 (R10)', async () => {
    // **실제로 내주는 카드**를 본다 -- 문서만 고치면 게시되는 카드는 그대로다.
    // 여기서 걸리게 두는 이유는 하나다: 빠뜨린 카드가 **등재 심사가 아니라
    // 시험에서** 먼저 걸려야 한다.
    const card = await fetch(`${base}/.well-known/agent-card.json`).then((r) => r.json())
    expect(card.skills.length).toBeGreaterThan(0)
    for (const skill of card.skills) {
      const kinds = skill.tags.filter((t: string) => t.startsWith('chofam:kind/'))
      expect(kinds, skill.id).toHaveLength(1)
      expect(skill.tags, skill.id).toContain('chofam:scope/party')
    }
  })

  it('카드는 오리진 루트에 있고 A2A 경로 아래가 아니다 (RFC 8615)', async () => {
    // ANS 프로브는 이 자리만 본다.
    expect((await fetch(`${base}/a2a/.well-known/agent-card.json`)).status).toBe(404)
  })

  it('카드의 url이 실제 A2A endpoint를 가리킨다', async () => {
    const card = await fetch(`${base}/.well-known/agent-card.json`).then((r) => r.json())
    expect(new URL(card.url).pathname).toBe('/a2a')
  })

  it('인증 없는 요청을 거부한다 — 페이로드를 보기 전에', async () => {
    const body = await rpc(NORMAL.transition(), null)
    expect(body.error.code).toBe(-32002)
    expect(body.error.message).toBe('UNAUTHENTICATED')
  })

  it('틀린 토큰을 거부한다', async () => {
    const body = await rpc(NORMAL.transition(), 'wrong')
    expect(body.error.code).toBe(-32002)
  })

  it('정상 이벤트를 저장한다', async () => {
    const e = NORMAL.transition()
    const body = await rpc(e)
    expect(body.result.status).toBe('stored')

    const { rows } = await pool.query('SELECT 1 FROM source WHERE event_id = $1', [e['id']])
    expect(rows).toHaveLength(1)
  })

  it('재전송에 중복을 만들지 않는다', async () => {
    const e = NORMAL.membership()
    expect((await rpc(e)).result.status).toBe('stored')
    expect((await rpc(e)).result.status).toBe('duplicate')
  })

  it('계약 위반을 영구 거부로 응답하고 값을 싣지 않는다', async () => {
    const e = NORMAL.membership()
    ;(e['data'] as Record<string, unknown>)['realName'] = '홍길동'

    const body = await rpc(e)
    expect(body.error.code).toBe(-32001)
    expect(body.error.message).toBe('FIELD_NOT_ALLOWED')
    expect(body.error.data.fields).toContain('data.realName')
    expect(JSON.stringify(body)).not.toContain('홍길동')
  })

  it('모르는 메서드를 거부한다 — 계산·정정은 노출되지 않는다', async () => {
    const body = await fetch(`${base}/a2a`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'compute/run', params: {} }),
    }).then((r) => r.json() as Promise<Record<string, any>>)
    expect(body.error.code).toBe(-32601)
  })

  it('깨진 JSON을 파싱 오류로 응답한다', async () => {
    const body = await fetch(`${base}/a2a`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: '{',
    }).then((r) => r.json() as Promise<Record<string, any>>)
    expect(body.error.code).toBe(-32700)
  })
})
