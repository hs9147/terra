/**
 * A2A Agent Card — [규격 적용분](../../docs/agent-card.md).
 *
 * **A2A는 v1.0.1이다.** chofam 규격 v1.0이 `0.3.0`으로 적었던 것은 오류이며
 * 규격 v1.2에서 정정됐다. 전송 선언도 0.x의 `preferredTransport`가 아니라
 * v1.0.1의 `supportedInterfaces[]`다.
 *
 * skill은 **둘뿐이다** — 이벤트 수신(T-2) · 리포트 조회(T-7).
 * **계산·정정은 노출하지 않는다.** 밖에서 실행을 유발할 수 있게 되면
 * I-3(재현성)의 실행 이력이 남의 요청에 좌우된다.
 */

export type CardSkill = {
  id: string
  name: string
  description: string
  /**
   * `chofam:kind/*`를 정확히 하나 갖고, **`chofam:scope/party`를 함께 갖는다**
   * (규격 v1.6 §8.1의 `R10`). 실행이면 `chofam:effect/*`도 갖는다.
   */
  tags: string[]
}

/**
 * 대상 선언 — **모든 skill이 단다**(`R10`).
 *
 * *"모든 에이전트는 파티 대상"*은 **패밀리 안에서만 통하던 전제**다. 외부
 * 에이전트에게는 카드가 게시하는 것이 전부이므로, 개인 단위만 이해하는 상대가
 * 파티 채널에 들어오면 **파티가 값을 치렀는데 산출은 개인에게 귀속된다.**
 *
 * terra의 위치가 *"규칙의 예외가 아니라 미적용"*이라는 정리와 어긋나지 않는다
 * (IR-2 §5) — 미적용은 **대상이 아직 없다**는 뜻이지 대상이 개인이라는 뜻이
 * 아니다. 대상이 생기면 그것은 파티다.
 */
const SCOPE_PARTY = 'chofam:scope/party'

/**
 * 이벤트 수신 — **실행이다.**
 *
 * 분류 기준은 부작용의 유무이고, 인입은 자기 저장소에 `SOURCE` 행을 남긴다.
 * 되돌림은 `reversible` — 행을 지울 수 있다.
 */
export const INGEST_SKILL: CardSkill = {
  id: 'event-ingest',
  name: '이벤트 수신',
  description:
    'society 전이 이벤트를 SOURCE로 기록한다. 같은 id 재전송은 중복을 만들지 않는다. 계약 위반은 저장 전에 거부한다.',
  tags: ['chofam:kind/action', 'chofam:effect/reversible', SCOPE_PARTY],
}

const SCHEME = {
  /** 조회용. 부작용이 없다. */
  service: 'serviceBearer',
  /** 인입용. **조회 토큰으로는 열리지 않는다.** */
  action: 'actionBearer',
} as const

/**
 * 스킴을 skill 구성에서 끌어낸다.
 *
 * 리포트를 읽으려고 넘긴 토큰이 그대로 인입 권한이 되면, **조회를 청한 호출자가
 * 관측치를 주입할 수 있는 상태**가 된다. 그래서 실행 경로와 조회 경로의 스킴을
 * 나눈다(E3).
 *
 * T-2 시점에는 skill이 인입 하나뿐이라 `actionBearer` 하나로 선다 —
 * 나눌 조회 경로가 아직 없다. T-7이 리포트 조회를 더할 때 `serviceBearer`가 붙는다.
 */
export function agentCard(origin: string, skills: CardSkill[] = [INGEST_SKILL]) {
  const endpoint = `${origin.replace(/\/$/, '')}/a2a`
  const hasAction = skills.some((s) => s.tags.includes('chofam:kind/action'))
  const hasQuery = skills.some((s) => s.tags.includes('chofam:kind/query'))

  const securitySchemes: Record<string, { type: 'http'; scheme: 'bearer'; description: string }> = {}
  if (hasQuery) {
    securitySchemes[SCHEME.service] = {
      type: 'http',
      scheme: 'bearer',
      description: '조회용. 배포 설정의 공유 비밀',
    }
  }
  if (hasAction) {
    securitySchemes[SCHEME.action] = {
      type: 'http',
      scheme: 'bearer',
      description: '인입용. 조회 토큰으로는 열리지 않는다',
    }
  }
  const primary = hasQuery ? SCHEME.service : SCHEME.action

  return {
    protocolVersion: '1.0.1',
    name: 'Terra Observer',
    description:
      'society 이벤트를 수신하고 리포트를 조회한다. 계산·정정은 노출하지 않는다.',
    url: endpoint,
    supportedInterfaces: [{ url: endpoint, protocolBinding: 'JSONRPC' }],
    version: '0.1.0',
    provider: { organization: 'CHOFAM', url: 'https://cho-fam.com' },
    capabilities: {
      // ANS 이름은 여기 담긴다 — 심사와 프로브가 이 값이 등록명과 같은지 본다.
      // 이름을 그만 쓸 때는 조용히 빼지 않는다. 빼면 card_mismatch 신호만 붙고
      // 호출자는 이유를 모른다. chofam에 tombstone을 요청한다.
      extensions: [
        {
          uri: 'https://cho-fam.web.app/ans/v1',
          required: false,
          params: { name: 'terra.observer.v1' },
        },
      ],
    },
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    securitySchemes,
    security: [{ [primary]: [] }],
    skills,
  }
}

export const ANS_NAME = 'terra.observer.v1'
export const ACTION_SCHEME = SCHEME.action
