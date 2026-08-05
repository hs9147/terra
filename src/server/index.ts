import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DEFAULT_DATASCHEMAS } from '../core/contract/whitelist.js'
import { agentCard } from './agent-card.js'
import { isAuthorized, loadTokens } from './auth.js'
import { extractEnvelope, ingest, UNAUTHENTICATED } from './ingest.js'

const PORT = Number(process.env.PORT ?? 8080)
const BASE_URL = process.env.TERRA_BASE_URL ?? `http://localhost:${PORT}`
const KNOWN_DATASCHEMAS = (process.env.TERRA_KNOWN_DATASCHEMAS ?? DEFAULT_DATASCHEMAS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

const TOKENS = loadTokens()

export const app = createServer(handle)

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'GET' && req.url === '/.well-known/agent-card.json') {
    return send(res, 200, agentCard(BASE_URL))
  }
  if (req.method !== 'POST' || req.url !== '/') {
    return send(res, 404, { error: 'not found' })
  }

  let body: unknown
  try {
    body = JSON.parse(await readBody(req))
  } catch {
    return send(res, 200, rpcError(null, -32700, 'Parse error'))
  }

  const rpc = body as Record<string, unknown>
  const id = (rpc?.['id'] as string | number | null) ?? null

  if (rpc?.['jsonrpc'] !== '2.0' || typeof rpc['method'] !== 'string') {
    return send(res, 200, rpcError(id, -32600, 'Invalid Request'))
  }
  if (rpc['method'] !== 'message/send') {
    return send(res, 200, rpcError(id, -32601, 'Method not found'))
  }

  // 인증은 검증보다 먼저다. 미인증 요청의 페이로드는 들여다보지 않는다.
  if (!isAuthorized(req.headers.authorization, TOKENS)) {
    return send(res, 200, rpcError(id, UNAUTHENTICATED, 'UNAUTHENTICATED'))
  }

  const envelope = extractEnvelope(rpc['params'])
  if (envelope === undefined) {
    return send(res, 200, rpcError(id, -32602, 'Invalid params'))
  }

  try {
    const outcome = await ingest(envelope, { knownDataschemas: KNOWN_DATASCHEMAS })
    if (outcome.ok) {
      return send(res, 200, { jsonrpc: '2.0', id, result: outcome.result })
    }
    return send(res, 200, { jsonrpc: '2.0', id, error: outcome.error })
  } catch (err) {
    // 일시 오류다. 영구 거부와 구분해야 society Outbox가 재시도할 수 있다.
    console.error('ingest failed', err)
    return send(res, 200, rpcError(id, -32603, 'Internal error'))
  }
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(payload)
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, () => console.log(`terra ingest listening on ${PORT}`))
}
