import { randomUUID } from 'node:crypto'
import { db, type Db } from './db.js'

/**
 * T-7 환류 발행 증적 기록.
 *
 * **보내는 일은 여기 없다.** society A2A 인바운드(`S-11`)가 아직 서지 않았고,
 * terra 쪽 완료 기준은 게시를 요구하지 않는다 — 업무지시서가 그렇게 적었다:
 * *"**게시 자체는 완료 기준이 아니다** — terra 작업의 완료가 남의 판단에 걸리면 안 된다."*
 *
 * 그래서 이 모듈은 **응답을 받아 적는 자리**만 세운다. 보내는 쪽이 붙으면
 * 그 응답을 그대로 여기로 넘긴다.
 */

/** society가 정한 열거 4종. **terra가 늘리지 않는다** — 소유가 society다 */
export type DeliveryReason = 'POSTED' | 'NO_TARGET_CHANNEL' | 'SUPPRESSED_BY_POLICY' | 'DUPLICATE'

export type DeliveryKind = 'periodic_report' | 'threshold_alert'

/**
 * society `message/send`의 동기 응답.
 *
 * ⚠️ **양쪽 문서가 이 필드 이름에서 갈려 있다.** society `work-order.md` §S-11은
 * `channelPid`(가명)로 적고 terra `work-order.md`·아키텍처는 `channelRef`로 적는다.
 * **`Pid`가 맞다** — society가 가명 규약(HMAC)을 그 자리에 못박아 뒀고,
 * `Ref`로 읽으면 원본 식별자를 기대하게 된다. 총괄에 올렸다.
 */
export type SocietyPostResult = {
  posted: boolean
  channelPid: string | null
  reason: DeliveryReason
}

export type Delivery = {
  findingId: string
  kind: DeliveryKind
  busEventId: string
  result: SocietyPostResult
}

/**
 * 발신 메시지 식별자를 만든다 — **terra가 생성한다**(3차 답변 R3-4).
 *
 * 환류를 동기 Message 응답으로 받기로 하면서 A2A Task가 열리지 않게 됐고,
 * 따라서 Task ID를 담을 수 없다.
 */
export const newBusEventId = (): string => `terra-${randomUUID()}`

/**
 * 발신 결과를 적는다.
 *
 * **미게시도 적는다.** 안 실린 것을 남기지 않으면 *"왜 이 Finding이 채널에 없나"*에
 * 답할 자리가 없어지고, terra가 society를 들여다봐야만 알 수 있게 된다 —
 * 폴링을 두지 않기로 한 판단이 거기서 무너진다.
 *
 * **같은 Finding을 두 번 적지 않는다.** 스키마가 막고, 여기서는 그 사실을 돌려준다 —
 * 던지면 한 건의 중복이 그 실행의 나머지 발신을 멈춘다.
 */
export async function recordDelivery(
  delivery: Delivery,
  pool: Db = db(),
): Promise<{ kind: 'recorded' | 'duplicate'; id?: string }> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO delivery (finding_id, kind, bus_event_id, posted, channel_pid, reason)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (finding_id) DO NOTHING
     RETURNING id`,
    [
      delivery.findingId,
      delivery.kind,
      delivery.busEventId,
      delivery.result.posted,
      delivery.result.channelPid,
      delivery.result.reason,
    ],
  )
  const row = rows[0]
  return row === undefined ? { kind: 'duplicate' } : { kind: 'recorded', id: row.id }
}

/** 아직 보내지 않은 Finding. **보내는 쪽이 붙을 때 이 목록을 쓴다** */
export async function undelivered(runId: string, pool: Db = db()): Promise<string[]> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT f.id FROM finding f
      LEFT JOIN delivery d ON d.finding_id = f.id
      WHERE f.run_id = $1 AND d.id IS NULL
      ORDER BY f.id`,
    [runId],
  )
  return rows.map((r) => r.id)
}
