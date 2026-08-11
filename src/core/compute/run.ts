import { payloadHash } from '../contract/hash.js'
import type { Period } from './indicators.js'

/**
 * 입력 스냅샷 — 마감 규칙(D-7).
 *
 * 실행은 마감 시각 `W`까지 `time <= W`인 수신분만 입력으로 고정한다.
 * **`W` 이후 도착한 지연분은 이 실행을 다시 계산하지 않는다** — 재계산하면 같은
 * 기간 리포트가 둘이 되고 이미 게시된 것과 어긋난다. 다음 실행의 입력에 들어가고
 * 정정으로 드러난다.
 */
export type InputSnapshot = {
  watermark: string
  count: number
  /** 거부 기록도 입력이다 — `system.rejection_count`가 이것을 센다. */
  rejectionCount: number
  /** 입력 집합의 신원. 같은 집합이면 같은 값이다. */
  hash: string
}

/**
 * 스냅샷 신원.
 *
 * 봉투 `id`와 페이로드 해시 쌍을 정렬해 해시한다 — 도착 순서가 달라도 같은
 * 집합이면 같은 값이 나와야 한다. 전체 목록을 저장하지 않는 이유는 스냅샷이
 * 커지기 때문이고, 재현성에 필요한 것은 **집합의 신원**이지 목록 자체가 아니다.
 *
 * **거부 기록도 함께 넣는다.** `system.rejection_count`가 그것을 세므로 계산의
 * 입력이다 — 빼 두면 거부가 늘어도 `runHash`가 같아지고, **같은 해시에 다른
 * 결과가 나온다.** I-3은 "동일 입력 스냅샷이면 동일 결과"를 말하므로 결과를
 * 바꾸는 것은 전부 스냅샷에 들어가야 한다.
 */
export function snapshotOf(
  entries: Array<{ eventId: string; contentHash: string }>,
  rejections: Array<{ id: string; code: string }>,
  watermark: string,
): InputSnapshot {
  const sorted = [
    ...entries.map((e) => `event:${e.eventId}:${e.contentHash}`),
    ...rejections.map((r) => `reject:${r.id}:${r.code}`),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return {
    watermark,
    count: entries.length,
    rejectionCount: rejections.length,
    hash: payloadHash(sorted),
  }
}

/**
 * `runHash` — 재현성의 근거(I-3).
 *
 * 동일 입력 스냅샷 + 동일 지표 버전이면 동일 값이다. **시각이나 실행 순서는
 * 들어가지 않는다** — 들어가면 같은 입력을 다시 돌려도 값이 달라진다.
 */
export function runHash(args: {
  period: Period
  snapshot: InputSnapshot
  /** 지표 키 → 그 실행이 쓴 정의 버전. */
  indicatorVersions: Record<string, number>
}): string {
  return payloadHash({
    period: args.period,
    watermark: args.snapshot.watermark,
    snapshotHash: args.snapshot.hash,
    snapshotCount: args.snapshot.count,
    rejectionCount: args.snapshot.rejectionCount,
    indicatorVersions: args.indicatorVersions,
  })
}
