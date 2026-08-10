/**
 * 초기 지표 목록 — 개발 기획서 §4 중 **society 이벤트만으로 계산 가능한 부분집합**.
 *
 * 저장소 집계가 필요한 것(정산 분포·작품 등록 수 등)은 T-8에서 편입한다.
 *
 * **검수 반려율은 등록하지 않는다.** 어떤 전이가 반려인지가 정해지지 않았다 —
 * 파티 상태 9종은 확정됐으나 유효 전이 쌍이 없다(3차 재질의 R3-7). 추측으로
 * 등록하면 지표가 조용히 틀린다. 전이 그래프가 오면 등록한다.
 *
 * 이 파일은 코어다. 인프라도 환경도 모른다.
 */

export type UpstreamRule = {
  /** 규칙의 소유자. terra가 아닌 곳이 정의를 갖고 있다는 사실을 명시한다. */
  owner: string
  channels?: string[]
  criterion: string
  windowHours?: number
  nullWhen?: string[]
  falseWhen?: string
}

export type IndicatorDef = {
  key: string
  name: string
  /** 재생산 자본 축 (개발 기획서 §4). */
  capital: string
  /** 정의식·해석 규칙. */
  definition: string
  requiredEvents: string[]
  /** 최소 집계 단위. 이 수 미만이면 그 단위로 보고하지 않는다(P-1). */
  minAggregation: number
  caveats: string[]
  /**
   * society가 소유한 판정 규칙.
   *
   * 지표 정의의 일부가 terra Registry 밖에 있는 경우에만 채운다. 이것이 채워진
   * 지표는 `boundDataschema`가 가리키는 계약 버전에 묶인다 — 규칙이 바뀌면
   * 계약 버전이 올라가고 지표도 새 버전이 된다(2차 답변 R-8).
   */
  upstreamRule?: UpstreamRule
  boundDataschema?: string
}

/** 최소 집계 단위 기본값. 지표별로 재정의한다. */
export const DEFAULT_MIN_AGGREGATION = 5

export const CATALOG: IndicatorDef[] = [
  {
    key: 'participant.inflow',
    name: '신규 참여자 유입',
    capital: '참여·주의 자본',
    definition:
      '기간 내 처음 관측된 participantPid의 수. `party.membership`의 action=joined 중 이전 기간에 같은 participantPid가 관측되지 않은 것.',
    requiredEvents: ['society.party.membership'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: [
      'terra 관측 시작 이전의 참여는 신규로 잡힌다 — 기준선 구간의 유입은 과대 계상된다.',
      '참여자를 사람으로 전제한다 — 에이전트가 파티 구성원으로 들어오면 값이 조용히 오염된다(4차 질의 R4-2).',
    ],
  },
  {
    key: 'participant.rejoin_rate',
    name: '완료 후 재참여율',
    capital: '참여·주의 자본',
    definition:
      '완료 파티(to=Completed)에 joined였던 participantPid 중, 그 이후 다른 partyPid에 joined로 다시 나타난 비율.',
    requiredEvents: ['society.party.membership', 'society.party.transition'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: [
      '재참여는 미래에 일어난다 — 관측 창이 짧으면 분모만 쌓이고 분자가 늦게 붙어 낮게 나온다.',
      '참여자를 사람으로 전제한다 — 에이전트가 파티 구성원으로 들어오면 값이 조용히 오염된다(4차 질의 R4-2).',
    ],
  },
  {
    key: 'party.dropout_rate',
    name: '파티 중도 이탈률',
    capital: '참여·주의 자본',
    definition:
      'joined 대비 action=left & reason=withdrew의 비율. reason=expired는 이탈로 보지 않는다.',
    requiredEvents: ['society.party.membership'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: [
      'withdrew와 expired의 구분은 society의 판정이다 — terra는 그 판정을 검증하지 않는다.',
      '참여자를 사람으로 전제한다 — 에이전트가 파티 구성원으로 들어오면 값이 조용히 오염된다(4차 질의 R4-2).',
    ],
  },
  {
    key: 'party.completion_rate',
    name: '파티 완료율',
    capital: '창작·노동 자본',
    definition: '종료 전이(to ∈ {Completed, Cancelled}) 중 to=Completed의 비율.',
    requiredEvents: ['society.party.transition'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: ['진행 중인 파티는 분모에 들어가지 않는다 — 기간 말에 몰린 파티는 다음 기간에 반영된다.'],
  },
  {
    key: 'role.fill_time',
    name: '역할 충원 시간',
    capital: '창작·노동 자본',
    definition:
      '같은 (partyPid, roleKey)의 phase=posted 시각과 phase=filled 시각의 차. phase=expired로 끝난 건은 제외한다.',
    requiredEvents: ['society.recruitment'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: ['expired 건을 빼므로, 충원에 실패한 역할이 많을수록 남은 값은 낙관적으로 치우친다.'],
  },
  {
    key: 'settlement.evidence_rate',
    name: '정산 증적 완결률',
    capital: '창작·노동 자본',
    definition: 'to ∈ {Settling, Completed} 전이 중 evidenceAttached=true의 비율.',
    requiredEvents: ['society.party.transition'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: ['첨부 여부일 뿐 증적의 타당성이 아니다 — 내용 검증은 terra의 몫이 아니다.'],
  },
  {
    key: 'evaluation.score_distribution',
    name: '상호평가 점수 분포',
    capital: '신뢰 자본',
    definition:
      '기간 내 `evaluation.completed`의 scores를 전부 합쳐 만든 분포. **파티 단위로 나누지 않는다.**',
    requiredEvents: ['society.evaluation.completed'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: [
      '파티당 평가 수(3~5)가 최소 집계 단위 미만이므로 파티 단위로는 보고하지 않는다(P-1).',
      '평가자·피평가자를 알 수 없다 — 계약이 집계 형태이므로 누가 누구를 평가했는지는 관측 대상이 아니다.',
    ],
  },
  {
    key: 'evaluation.participation_rate',
    name: '평가 참여율',
    capital: '신뢰 자본',
    definition: '기간 내 evaluatorCount의 합 / expectedCount의 합.',
    requiredEvents: ['society.evaluation.completed'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: ['파티별 비율의 평균이 아니라 합의 비다 — 작은 파티가 과대 반영되지 않는다.'],
  },
  {
    key: 'consult.usage',
    name: '에이전트 자문 이용률',
    capital: '지식 자본',
    definition: '`agent.consult` 건수를 channelKind별로 나눈 것. **C1~C4 전부가 대상이다.**',
    requiredEvents: ['society.agent.consult'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    caveats: [
      '이벤트가 판정 후에 발신되므로 자문 시점이 아니라 판정 시점 기준이다 — 봉투 `time`의 정의는 회신 대기(R3-1).',
    ],
  },
  {
    key: 'consult.adoption_rate',
    name: '자문 채택률',
    capital: '지식 자본',
    definition:
      'adopted=true / (adopted=true + adopted=false). null은 분모에서 제외한다. **C1 채널만 대상이다** — C2~C4는 연결할 전이가 없어 항상 null이다.',
    requiredEvents: ['society.agent.consult'],
    minAggregation: DEFAULT_MIN_AGGREGATION,
    upstreamRule: {
      owner: 'society',
      channels: ['C1'],
      criterion: '자문 응답 게시 후 같은 파티에서 상태 전이가 1건 이상 발생',
      windowHours: 72,
      nullWhen: ['대상 밖(C2·C3·C4)', '시간 창 미경과'],
      falseWhen: '시간 창 안에 전이가 없음',
    },
    boundDataschema: 'society.event/1.0',
    caveats: [
      '판정은 society가 한다 — terra는 관측하지 않고 받아 적는다. 규칙이 바뀌면 계약 버전이 올라가고 이 지표도 새 버전이 된다.',
      '시간 창 안의 전이가 자문 때문이라는 인과는 증명되지 않는다 — 상관이다.',
    ],
  },
  {
    key: 'system.event_lag',
    name: '이벤트 처리 지연',
    capital: '시스템 건전성',
    definition: '봉투 `time`과 `SOURCE.received_at`의 차. 원천은 terra 자체다.',
    requiredEvents: [],
    // 사람에 관한 지표가 아니므로 최소 집계 단위를 두지 않는다.
    minAggregation: 1,
    caveats: [
      '유실은 잡히지 않는다 — terra는 도착한 것만 다루므로 오지 않은 이벤트의 지연은 무한이 아니라 관측 불가다.',
    ],
  },
  {
    key: 'system.rejection_count',
    name: '계약 위반 거부 건수',
    capital: '시스템 건전성',
    definition: '거부 기록의 사유 코드별 건수. 원천은 terra 자체다.',
    requiredEvents: [],
    minAggregation: 1,
    caveats: ['페이로드를 남기지 않으므로 무엇이 왔는지는 알 수 없다 — 어느 필드가 걸렸는지까지다.'],
  },
]

/**
 * 아직 등록하지 않은 것과 그 이유. 빠뜨린 것과 뺀 것을 구분하기 위해 남긴다.
 *
 * `awaiting`은 무엇이 오면 등록되는지다 — D-5 항목은 `docs/aggregate-request.md`의
 * 집계 키를 가리킨다. 거절 회신이 오면 이유를 그 회신으로 바꿔 남긴다.
 */
export const DEFERRED: Array<{ name: string; reason: string; awaiting: string }> = [
  {
    name: '검수 반려율',
    reason: '어떤 전이가 반려인지 정해지지 않았다 — 추측으로 등록하면 지표가 조용히 틀린다.',
    awaiting: 'society: 유효 전이 쌍 (3차 재질의 R3-7)',
  },
  {
    name: '정산 분포',
    reason: 'society 이벤트에 금액이 없다. 정산 증적 완결률은 evidenceAttached로 이미 계산된다.',
    awaiting: 'afo: settlement.amount_buckets (D-5)',
  },
  {
    name: '작품 등록 수·무단 사용 사건 추이',
    reason: 'society 이벤트에 창작·권리 축이 없다.',
    awaiting: 'a_guild: work.registered · infringement.detected · infringement.resolved (D-5)',
  },
  {
    name: '자문 응답 시간',
    reason: 'society의 agent.consult에는 응답 시간이 없다.',
    awaiting: 'ethos·mentor: consult.response_time (D-5)',
  },
  {
    name: '자문 이용률의 교차 검증',
    reason:
      'society 이벤트만으로는 하한까지다 — 파티 밖 경로의 자문이 발행되지 않으면 관측되지 않는다.',
    awaiting: 'ethos·mentor: consult.responses (D-5)',
  },
]
