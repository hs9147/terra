import { PID_PATTERN } from '../contract/whitelist.js'
import { formatValue, parseTokens, render, type Resolver } from './narrative.js'

/**
 * Finding Builder.
 *
 * 계산 결과에 **신뢰 등급·주의점·정정 사실**을 결합한다. 수치는 만들지 않고
 * `COMPUTATION` 참조로만 삽입한다(I-1). 개인 지목과 소집계 노출을 검증한다(P-1·P-4).
 *
 * **원인 귀속은 하지 않는다** — 내부 이벤트만으로는 "무엇이" 까지이고 "왜"는
 * 외부에 있는 경우가 많다. 외부 요인 판단은 afo가 하며 terra는 참조할 수 있으나
 * 스스로 산출하지 않는다.
 */

/** I-5. `전망`은 형에만 있고 산출하지 않는다 — terra 지표는 전부 뒤를 본다. */
export type Confidence = '확정' | '추정' | '전망'

export type ComputationRow = {
  id: string
  indicatorKey: string
  version: number
  value: Record<string, unknown>
  inputCount: number
}

export type IndicatorMeta = {
  key: string
  minAggregation: number
  caveats: string[]
  /** 판정이 terra 밖에 있으면 terra가 관측한 것이 아니다. */
  hasUpstreamRule: boolean
}

export type RunMeta = {
  periodLabel: string
  /** 지연 도착분이 있으면 그 사실을 서술한다(D-7). */
  lateArrivalCount: number
  previousRunHash: string | null
}

export type Finding = {
  indicatorKey: string
  confidence: Confidence
  narrative: string
  caveats: string[]
  computationIds: string[]
  /** 최소 집계 단위 미달로 감춘 버킷의 이름. */
  suppressedBuckets: string[]
}

export type Omission = { indicatorKey: string; reason: string }

/** 원인 귀속의 한계 — 모든 Finding에 붙는다. */
const ATTRIBUTION_CAVEAT =
  '내부 이벤트만으로는 무엇이 일어났는지까지다 — 왜인지는 귀속하지 않는다. 외부 요인 판단은 afo의 몫이다.'

const RESTATEMENT_CAVEAT =
  '이전 실행 이후 도착한 지연분이 이 실행의 입력에 포함됐다. 이전 실행은 다시 계산하지 않았고 그 결과는 그대로다.'

const UPSTREAM_CAVEAT =
  '이 수치의 판정은 발행 저장소가 한다 — terra는 관측하지 않고 받아 적는다.'

const SUPPRESSION_CAVEAT =
  '최소 집계 단위에 못 미치는 구간은 감췄다. 합계는 감춘 구간을 포함한다.'

/** 지표별 서술 형판. **글자 부분에 숫자를 쓸 수 없다** — 토큰만이 수치를 낳는다. */
export const TEMPLATES: Record<string, string> = {
  'participant.inflow': '{{period}} 신규 참여자는 {{participant.inflow/count}}명이다.',
  'participant.rejoin_rate':
    '{{period}}에 완료된 파티의 참여자 {{participant.rejoin_rate/cohort}}명 가운데 {{participant.rejoin_rate/rejoined}}명이 다른 파티에 다시 참여했다 — {{participant.rejoin_rate/rate}}.',
  'party.dropout_rate':
    '{{period}} 합류 {{party.dropout_rate/joined}}건에 대해 자발적 이탈이 {{party.dropout_rate/withdrew}}건이다 — {{party.dropout_rate/rate}}. 기간 만료로 끝난 건은 이탈로 세지 않았다.',
  'party.completion_rate':
    '{{period}} 종료된 파티 {{party.completion_rate/terminal}}건 가운데 완료가 {{party.completion_rate/completed}}건이다 — {{party.completion_rate/rate}}.',
  'role.fill_time':
    '{{period}} 충원된 역할은 {{role.fill_time/count}}건이고 충원까지 걸린 시간의 중앙값은 {{role.fill_time/medianSeconds}}이다.',
  'settlement.evidence_rate':
    '{{period}} 정산 단계 전이 {{settlement.evidence_rate/transitions}}건 가운데 증적이 첨부된 것은 {{settlement.evidence_rate/attached}}건이다 — {{settlement.evidence_rate/rate}}.',
  'review.rejection_rate':
    '{{period}} 검수 결과가 난 전이 {{review.rejection_rate/reviewed}}건 가운데 반려는 {{review.rejection_rate/rejected}}건이다 — {{review.rejection_rate/rate}}.',
  'evaluation.score_distribution':
    '{{period}} 상호평가 점수는 {{evaluation.score_distribution/total}}건이 관측됐다. 분포는 첨부한다.',
  'evaluation.participation_rate':
    '{{period}} 평가 제출은 기대 {{evaluation.participation_rate/expected}}건에 대해 {{evaluation.participation_rate/submitted}}건이다 — {{evaluation.participation_rate/rate}}.',
  'consult.usage': '{{period}} 에이전트 자문은 {{consult.usage/total}}건이다. 채널별 내역은 첨부한다.',
  'consult.adoption_rate':
    '{{period}} 판정이 확정된 자문 {{consult.adoption_rate/decided}}건 가운데 채택은 {{consult.adoption_rate/adopted}}건이다 — {{consult.adoption_rate/rate}}.',
  'system.event_lag':
    '{{period}} 수신 이벤트 {{system.event_lag/count}}건의 처리 지연 중앙값은 {{system.event_lag/medianSeconds}}이고 최대는 {{system.event_lag/maxSeconds}}이다.',
  'system.unexpected_transition':
    '{{period}} 유효 전이 쌍 밖의 전이는 {{system.unexpected_transition/total}}건이다. 쌍별 내역은 첨부한다.',
  'system.rejection_count':
    '{{period}} 계약 위반으로 거부된 이벤트는 {{system.rejection_count/total}}건이다. 사유별 내역은 첨부한다.',
}

/** 값이 지도형(버킷)인 필드 — 최소 집계 단위 미달 버킷을 감춘다. */
const BUCKET_FIELDS: Record<string, string> = {
  'evaluation.score_distribution': 'histogram',
  'consult.usage': 'byChannel',
  'system.unexpected_transition': 'pairs',
  'system.rejection_count': 'byCode',
}

export type BuildResult = { findings: Finding[]; omissions: Omission[] }

export function buildFindings(
  computations: ComputationRow[],
  metas: IndicatorMeta[],
  run: RunMeta,
): BuildResult {
  const metaByKey = new Map(metas.map((m) => [m.key, m]))
  const byKey = new Map(computations.map((c) => [c.indicatorKey, c]))

  const findings: Finding[] = []
  const omissions: Omission[] = []

  for (const comp of [...computations].sort((a, b) => (a.indicatorKey < b.indicatorKey ? -1 : 1))) {
    const meta = metaByKey.get(comp.indicatorKey)
    if (!meta) {
      omissions.push({ indicatorKey: comp.indicatorKey, reason: '지표 정의를 찾지 못했다' })
      continue
    }
    const template = TEMPLATES[comp.indicatorKey]
    if (!template) {
      omissions.push({ indicatorKey: comp.indicatorKey, reason: '서술 형판이 없다' })
      continue
    }

    // 최소 집계 단위 미달이면 보고하지 않는다. 이 계산은 이미 기간 전체 합산이라
    // 더 합칠 상위 단위가 없다 -- 합쳐도 개인이 드러나면 빼는 것이 규칙이다(P-1).
    if (comp.inputCount < meta.minAggregation) {
      omissions.push({
        indicatorKey: comp.indicatorKey,
        reason: `최소 집계 단위 미달 — 입력 ${comp.inputCount}건, 기준 ${meta.minAggregation}건`,
      })
      continue
    }

    // 분모가 없으면 서술할 수치가 없다. 0으로 적으면 사실이 아니다.
    const refs = parseTokens(template)
    const missing = refs.find(
      (r) => r.kind === 'value' && !hasValue(byKey.get(r.indicatorKey), r.field),
    )
    if (missing) {
      omissions.push({
        indicatorKey: comp.indicatorKey,
        reason: '서술에 필요한 값이 비어 있다 — 분모가 없거나 표본이 없다',
      })
      continue
    }

    const suppressedBuckets = suppressBuckets(comp, meta)
    const rendered = render(template, resolverFor(byKey, run.periodLabel))

    // P-4. 집계만 넣었으니 나올 수 없으나, 나오면 새는 것이므로 검증한다.
    assertNoIndividual(rendered.text)

    const caveats = [...meta.caveats, ATTRIBUTION_CAVEAT]
    if (meta.hasUpstreamRule) caveats.push(UPSTREAM_CAVEAT)
    if (suppressedBuckets.length > 0) caveats.push(SUPPRESSION_CAVEAT)
    if (run.lateArrivalCount > 0) caveats.push(restatementCaveat(run))

    findings.push({
      indicatorKey: comp.indicatorKey,
      confidence: gradeConfidence(meta, run),
      narrative: rendered.text,
      caveats,
      computationIds: rendered.computationIds,
      suppressedBuckets,
    })
  }

  return { findings, omissions }
}

/**
 * 신뢰 등급.
 *
 * **`전망`은 산출하지 않는다** — terra 지표는 전부 관측된 과거를 본다.
 * 형에 남겨 둔 것은 계약(개발 기획서 F4)이 셋을 정했기 때문이고, 전망을 내는
 * 주체가 생기면 그때 쓴다.
 */
export function gradeConfidence(meta: IndicatorMeta, run: RunMeta): Confidence {
  // 판정이 밖에 있으면 terra가 관측한 것이 아니다.
  if (meta.hasUpstreamRule) return '추정'
  // 지연분이 섞인 실행은 그 기간을 다 본 것이 아니다.
  if (run.lateArrivalCount > 0) return '추정'
  return '확정'
}

function restatementCaveat(run: RunMeta): string {
  const base = `${RESTATEMENT_CAVEAT} 지연분 ${run.lateArrivalCount}건.`
  return run.previousRunHash ? `${base} 이전 실행 ${run.previousRunHash.slice(0, 12)}.` : base
}

function hasValue(comp: ComputationRow | undefined, field: string): boolean {
  if (!comp) return false
  const v = comp.value[field]
  return v !== null && v !== undefined
}

function resolverFor(byKey: Map<string, ComputationRow>, periodLabel: string): Resolver {
  return {
    periodLabel,
    value(indicatorKey, field) {
      const comp = byKey.get(indicatorKey)
      if (!comp) return undefined
      const raw = comp.value[field]
      if (raw === null || raw === undefined) return undefined
      return { text: formatValue(field, raw), computationId: comp.id }
    },
  }
}

/** 미달 버킷을 감춘다. 합계는 남긴다 — 채널별로 못 나눌 뿐 총량은 관측이다. */
function suppressBuckets(comp: ComputationRow, meta: IndicatorMeta): string[] {
  const field = BUCKET_FIELDS[comp.indicatorKey]
  if (!field) return []
  const buckets = comp.value[field]
  if (buckets === null || typeof buckets !== 'object' || Array.isArray(buckets)) return []

  return Object.entries(buckets as Record<string, unknown>)
    .filter(([, n]) => typeof n === 'number' && n < meta.minAggregation)
    .map(([k]) => k)
    .sort()
}

/** 가명 ID가 서술에 들어가면 개인 단위 지목이다(P-4). */
export function assertNoIndividual(text: string): void {
  for (const word of text.split(/[^0-9A-Za-z]+/)) {
    if (PID_PATTERN.test(word)) {
      throw new Error('서술에 개인 단위 식별자가 들어 있다 (P-4)')
    }
  }
}
