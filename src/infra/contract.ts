import { serialize, whitelistDocument } from '../core/contract/publish.js'

/**
 * 화이트리스트 절을 표준 출력으로 낸다 — society 정본 파일에 그대로 실릴 바이트다.
 *
 *   npm run contract:export > whitelist-section.json
 *
 * DB를 쓰지 않는다. 정본은 `whitelist.ts`이고 이 명령은 그것을 옮길 뿐이다.
 */
process.stdout.write(serialize(whitelistDocument()))
