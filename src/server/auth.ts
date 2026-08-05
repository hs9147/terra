/**
 * 발신자 인증 — 공유 비밀 Bearer.
 *
 * 인증이 없으면 누구나 관측치를 주입할 수 있고, 그러면 I-2(출처 증적)는
 * 형식만 충족된다. 봉투에 `source: "society"`가 적혀 있다는 것과 society가
 * 보냈다는 것은 다르다.
 *
 * 토큰이 복수인 이유 — 회전 90일에 무중단 교체를 위한 7일 중첩 구간이 있다
 * (2차 답변 R-12). 발급·회전은 주관자가 배포 설정으로 한다.
 */
export function loadTokens(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.TERRA_INGEST_TOKENS ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
}

export function isAuthorized(authorization: string | undefined, tokens: string[]): boolean {
  if (tokens.length === 0) return false // 토큰 미설정은 개방이 아니라 차단이다
  if (!authorization?.startsWith('Bearer ')) return false
  const presented = authorization.slice('Bearer '.length).trim()
  return tokens.some((t) => timingSafeEqual(t, presented))
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
