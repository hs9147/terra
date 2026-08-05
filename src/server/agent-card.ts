import { WHITELIST_VERSION } from '../core/contract/whitelist.js'

/**
 * A2A Agent Card.
 *
 * skill은 이벤트 수신 하나다. 리포트 조회는 T-7에서 추가된다.
 * **계산·정정은 노출하지 않는다** — 외부에서 실행을 유발할 수 있게 되면
 * I-3(재현성)의 실행 이력이 society 쪽 요청에 좌우된다.
 *
 * ANS 이름은 `terra.observer.v1`이지만 1차에는 ANS를 런타임 경로로 쓰지 않는다.
 * society는 배포 설정의 고정 목록으로 endpoint를 안다.
 */
export function agentCard(baseUrl: string) {
  return {
    protocolVersion: '0.3.0',
    name: 'terra.observer.v1',
    description: 'CHOFAM 생태계 관측 — society 연합 이벤트 수신',
    url: baseUrl,
    preferredTransport: 'JSONRPC',
    version: '0.1.0',
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer' },
    },
    security: [{ bearer: [] }],
    skills: [
      {
        id: 'ingest-society-event',
        name: '이벤트 수신',
        description: `society.event/1.0 봉투 수신. 계약(${WHITELIST_VERSION}) 위반은 저장 전에 거부한다.`,
        tags: ['ingest'],
        inputModes: ['application/json'],
        outputModes: ['application/json'],
      },
    ],
  }
}
