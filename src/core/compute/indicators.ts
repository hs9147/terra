/**
 * 지표 계산 — **결정론적 엔진만.** LLM 호출 없음(I-1).
 *
 * 이 파일은 코어다. DB도 시계도 환경도 모른다 — 같은 입력이면 같은 결과여야
 * 하고(I-3), 프로세스 밖 상태가 끼면 그 보장이 깨진다.
 *
 * 정의는 Indicator Registry가 갖는다. 여기 있는 것은 그 정의의 **실행**이며,
 * 정의가 바뀌면 Registry에 새 버전이 서고 이 코드도 함께 바뀐다.
 */

import { isAllowedTransition } from '../contract/whitelist.js'

export type Observation = {
  metric: string
  /** RFC3339. 봉투의 `time`이다. */
  occurredAt: string
  value: Record<string, unknown>
  partyPid: string | null
  participantPid: string | null
}

export type EngineInput = {
  /** **마감 시각 `W`까지 `time <= W`인 수신분 전부.** 기간 밖도 들어 있다 — 재참여율처럼 뒤를 돌아보는 지표가 있다. */
  observations: Observation[]
  /** 그 기간 수신분의 (수신 시각 − 봉투 `time`) 초. 원천이 terra 자체다. */
  lagSeconds: number[]
  /** 그 기간의 거부 기록. 페이로드는 없고 사유 코드뿐이다. */
  rejections: Array<{ code: string; receivedAt: string }>
}

export type Period = { start: string; end: string }

/** 계산 하나의 결과. `inputCount`는 최소 집계 단위 판정에 쓰인다(T-6). */
export type Computed = { value: Record<string, unknown>; inputCount: number }

const T = {
  transition: 'society.party.transition',
  membership: 'society.party.membership',
  recruitment: 'society.recruitment',
  evaluation: 'society.evaluation.completed',
  consult: 'society.agent.consult',
} as const

/** 기간은 `[start, end)`다. 끝을 열어 두어야 이어지는 기간이 겹치지 않는다. */
function inPeriod(o: { occurredAt: string }, p: Period): boolean {
  return o.occurredAt >= p.start && o.occurredAt < p.end
}

/**
 * 자문의 시간축은 `consultedAt`이다 — 봉투 `time`이 아니다.
 *
 * C1은 판정 후 1회 발신되므로 봉투 `time`이 자문보다 **72시간 뒤**다.
 * 그 값으로 기간을 나누면 이용률이 통째로 밀린다(3차 답변 R3-1).
 */
function consultedIn(o: Observation, p: Period): boolean {
  const at = str(o.value['consultedAt']) ?? o.occurredAt
  return at >= p.start && at < p.end
}

/**
 * 참여로 세는 편성 — **등록은 참여가 아니다**(IR-3 T③ 판정).
 *
 * 솔로 파티는 사람이 등록될 때 함께 생기고 그 사람이 자기 역할에 선다
 * (`reason: 'enrolled'`). 그것을 `joined`로 세면 **신규 참여자가 신규
 * 가입자와 같은 수가 된다** — 협업이 일어나지 않았는데 일어난 것처럼 읽힌다.
 *
 * 세 지표에 같은 규칙을 적용한다. 지표마다 다르게 하면 어느 숫자가 등록을
 * 포함하는지가 지표별로 갈리고, **숫자만 보고는 알 수 없다.**
 *
 * `party.dropout_rate`에서 특히 그렇다 — 등록이 분모에 들면 이탈률이
 * 가입자 수만큼 희석된다.
 */
function isParticipation(o: Observation): boolean {
  return o.value['action'] === 'joined' && o.value['reason'] !== 'enrolled'
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator
}

/** 중앙값. 입력을 정렬해 쓰므로 순서에 좌우되지 않는다. */
function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

type Calc = (input: EngineInput, period: Period) => Computed

const CALCS: Record<string, Calc> = {
  'participant.inflow': (input, period) => {
    const joins = input.observations
      .filter((o) => o.metric === T.membership && isParticipation(o))
      .filter((o) => o.participantPid !== null)
    // 참여자별 최초 joined가 이 기간 안이면 신규다. 스냅샷 전체를 보므로
    // 이전 기간에 이미 나타난 사람은 걸러진다.
    const firstSeen = new Map<string, string>()
    for (const o of joins) {
      const prev = firstSeen.get(o.participantPid!)
      if (prev === undefined || o.occurredAt < prev) firstSeen.set(o.participantPid!, o.occurredAt)
    }
    const fresh = [...firstSeen.values()].filter((t) => t >= period.start && t < period.end)
    return { value: { count: fresh.length }, inputCount: joins.filter((o) => inPeriod(o, period)).length }
  },

  'participant.rejoin_rate': (input, period) => {
    const completions = input.observations.filter(
      (o) => o.metric === T.transition && o.value['to'] === 'Completed' && o.partyPid !== null,
    )
    const joins = input.observations.filter(
      (o) => o.metric === T.membership && isParticipation(o) && o.participantPid !== null,
    )

    // 분모 — 그 기간에 완료된 파티에 참여했던 사람.
    const completedInPeriod = completions.filter((o) => inPeriod(o, period))
    const cohort = new Map<string, string>() // participantPid → 가장 이른 완료 시각
    for (const c of completedInPeriod) {
      for (const j of joins) {
        if (j.partyPid !== c.partyPid) continue
        const prev = cohort.get(j.participantPid!)
        if (prev === undefined || c.occurredAt < prev) cohort.set(j.participantPid!, c.occurredAt)
      }
    }

    // 분자 — 그 완료 이후 **다른 파티**에 다시 참여한 사람.
    let rejoined = 0
    for (const [pid, completedAt] of cohort) {
      const again = joins.some(
        (j) =>
          j.participantPid === pid &&
          j.occurredAt > completedAt &&
          !completedInPeriod.some((c) => c.partyPid === j.partyPid),
      )
      if (again) rejoined += 1
    }

    return {
      value: { rate: ratio(rejoined, cohort.size), rejoined, cohort: cohort.size },
      inputCount: cohort.size,
    }
  },

  'party.dropout_rate': (input, period) => {
    const ms = input.observations.filter((o) => o.metric === T.membership && inPeriod(o, period))
    const joined = ms.filter(isParticipation).length
    // expired는 이탈로 보지 않는다 — 판정은 society가 한다.
    const withdrew = ms.filter(
      (o) => o.value['action'] === 'left' && o.value['reason'] === 'withdrew',
    ).length
    return { value: { rate: ratio(withdrew, joined), withdrew, joined }, inputCount: ms.length }
  },

  'party.completion_rate': (input, period) => {
    const terminal = input.observations.filter(
      (o) =>
        o.metric === T.transition &&
        inPeriod(o, period) &&
        (o.value['to'] === 'Completed' || o.value['to'] === 'Cancelled'),
    )
    const completed = terminal.filter((o) => o.value['to'] === 'Completed').length
    return {
      value: { rate: ratio(completed, terminal.length), completed, terminal: terminal.length },
      inputCount: terminal.length,
    }
  },

  'role.fill_time': (input, period) => {
    const rs = input.observations.filter((o) => o.metric === T.recruitment)
    const posted = new Map<string, string>()
    for (const o of rs) {
      if (o.value['phase'] !== 'posted') continue
      const key = `${o.partyPid}\u0000${str(o.value['roleKey'])}`
      const prev = posted.get(key)
      if (prev === undefined || o.occurredAt < prev) posted.set(key, o.occurredAt)
    }
    // expired로 끝난 건은 제외된다 — filled만 짝을 이룬다.
    const seconds: number[] = []
    for (const o of rs) {
      if (o.value['phase'] !== 'filled' || !inPeriod(o, period)) continue
      const at = posted.get(`${o.partyPid}\u0000${str(o.value['roleKey'])}`)
      if (at === undefined) continue
      seconds.push((Date.parse(o.occurredAt) - Date.parse(at)) / 1000)
    }
    return {
      value: { count: seconds.length, medianSeconds: median(seconds) },
      inputCount: seconds.length,
    }
  },

  'settlement.evidence_rate': (input, period) => {
    const ts = input.observations.filter(
      (o) =>
        o.metric === T.transition &&
        inPeriod(o, period) &&
        (o.value['to'] === 'Settling' || o.value['to'] === 'Completed'),
    )
    const attached = ts.filter((o) => o.value['evidenceAttached'] === true).length
    return {
      value: { rate: ratio(attached, ts.length), attached, transitions: ts.length },
      inputCount: ts.length,
    }
  },

  // Delivered → Executing이 검수 반려이고 Delivered → Evaluating이 통과다.
  // 유효 전이 쌍에서 반려를 가리키는 유일한 경로다(3차 답변 R3-7).
  'review.rejection_rate': (input, period) => {
    const reviewed = input.observations.filter(
      (o) => o.metric === T.transition && inPeriod(o, period) && o.value['from'] === 'Delivered',
    )
    const rejected = reviewed.filter((o) => o.value['to'] === 'Executing').length
    return {
      value: { rate: ratio(rejected, reviewed.length), rejected, reviewed: reviewed.length },
      inputCount: reviewed.length,
    }
  },

  'evaluation.score_distribution': (input, period) => {
    const es = input.observations.filter((o) => o.metric === T.evaluation && inPeriod(o, period))
    // 파티 단위로 나누지 않는다 — 파티당 평가 수가 최소 집계 단위 미만이다(P-1).
    const histogram: Record<string, number> = {}
    let total = 0
    for (const o of es) {
      const scores = Array.isArray(o.value['scores']) ? (o.value['scores'] as unknown[]) : []
      for (const s of scores) {
        const n = num(s)
        if (n === null) continue
        const bucket = String(n)
        histogram[bucket] = (histogram[bucket] ?? 0) + 1
        total += 1
      }
    }
    return { value: { histogram, total }, inputCount: total }
  },

  'evaluation.participation_rate': (input, period) => {
    const es = input.observations.filter((o) => o.metric === T.evaluation && inPeriod(o, period))
    // 파티별 비율의 평균이 아니라 합의 비다 — 작은 파티가 과대 반영되지 않는다.
    let submitted = 0
    let expected = 0
    for (const o of es) {
      submitted += num(o.value['evaluatorCount']) ?? 0
      expected += num(o.value['expectedCount']) ?? 0
    }
    return {
      value: { rate: ratio(submitted, expected), submitted, expected },
      inputCount: es.length,
    }
  },

  'consult.usage': (input, period) => {
    const cs = input.observations.filter((o) => o.metric === T.consult && consultedIn(o, period))
    // C1~C4 전부가 대상이다.
    const byChannel: Record<string, number> = {}
    for (const o of cs) {
      const k = str(o.value['channelKind']) ?? 'unknown'
      byChannel[k] = (byChannel[k] ?? 0) + 1
    }
    return { value: { byChannel, total: cs.length }, inputCount: cs.length }
  },

  'consult.adoption_rate': (input, period) => {
    // C1만 대상이다 — C2~C4는 연결할 전이가 없어 adopted가 항상 null이다.
    const cs = input.observations.filter(
      (o) => o.metric === T.consult && consultedIn(o, period) && o.value['channelKind'] === 'C1',
    )
    const adopted = cs.filter((o) => o.value['adopted'] === true).length
    // null은 분모에서 제외한다.
    const decided = cs.filter((o) => typeof o.value['adopted'] === 'boolean').length
    return { value: { rate: ratio(adopted, decided), adopted, decided }, inputCount: decided }
  },

  'system.event_lag': (input) => ({
    value: {
      count: input.lagSeconds.length,
      medianSeconds: median(input.lagSeconds),
      maxSeconds: input.lagSeconds.length ? Math.max(...input.lagSeconds) : null,
    },
    inputCount: input.lagSeconds.length,
  }),

  // 거부하지 않고 센다 -- 조용히 무시하면 계산이 가정한 순서가 깨진 사실이
  // 드러나지 않는다. 거부는 발행 측 책임이라 terra가 하지 않는다.
  'system.unexpected_transition': (input, period) => {
    const ts = input.observations.filter((o) => o.metric === T.transition && inPeriod(o, period))
    const unexpected = ts.filter((o) => !isAllowedTransition(o.value['from'], o.value['to']))
    const pairs: Record<string, number> = {}
    for (const o of unexpected) {
      const key = `${String(o.value['from'])}→${String(o.value['to'])}`
      pairs[key] = (pairs[key] ?? 0) + 1
    }
    return { value: { total: unexpected.length, pairs }, inputCount: ts.length }
  },

  'system.rejection_count': (input, period) => {
    const rs = input.rejections.filter((r) => r.receivedAt >= period.start && r.receivedAt < period.end)
    const byCode: Record<string, number> = {}
    for (const r of rs) byCode[r.code] = (byCode[r.code] ?? 0) + 1
    return { value: { byCode, total: rs.length }, inputCount: rs.length }
  },
}

export const COMPUTABLE = Object.keys(CALCS)

/** Registry에 있으나 실행이 없는 지표는 계산하지 않는다 — 조용히 0을 내지 않는다. */
export function compute(key: string, input: EngineInput, period: Period): Computed | null {
  const calc = CALCS[key]
  return calc ? calc(input, period) : null
}
