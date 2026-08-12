import { serialize, whitelistDocument } from '../core/contract/publish.js'

/**
 * 화이트리스트 절을 표준 출력으로 낸다 — society 정본 파일에 그대로 실릴 바이트다.
 *
 *   npm run --silent contract:export > whitelist-section.json
 *
 * `--silent`가 필요하다 — `npm run`은 `> terra@0.1.0 …` 배너를 **stdout으로**
 * 내보내므로 빼면 파일 첫 두 줄이 배너가 된다. 해시 대상이 파일 바이트다.
 *
 * DB를 쓰지 않는다. 정본은 `whitelist.ts`이고 이 명령은 그것을 옮길 뿐이다.
 */
process.stdout.write(serialize(whitelistDocument()))
