-- T-6 Finding Builder
--
-- I-5("추정치를 사실처럼 표현하지 않는다")를 스키마가 강제한다. 신뢰 등급과
-- 주의점이 없는 Finding은 만들 수 없고, 계산 참조가 없는 Finding도 만들 수 없다
-- -- 수치는 생성되지 않고 참조로만 삽입된다(I-1).

CREATE TABLE finding (
  id            bigserial PRIMARY KEY,
  run_id        bigint NOT NULL REFERENCES computation_run (id),
  indicator_key text   NOT NULL,

  confidence    text   NOT NULL,
  narrative     text   NOT NULL,
  caveats       text[] NOT NULL,
  -- narrative의 수치가 어느 계산에서 왔는지. 비어 있을 수 없다.
  computation_ids bigint[] NOT NULL,
  -- 최소 집계 단위 미달로 감춘 버킷. 게시 측(T-7)이 이 목록을 존중한다.
  suppressed_buckets text[] NOT NULL DEFAULT '{}',

  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT finding_run_indicator_key UNIQUE (run_id, indicator_key),
  -- 전망은 형에만 있고 terra는 산출하지 않는다. 값으로는 허용해 둔다.
  CONSTRAINT finding_confidence_check CHECK (confidence IN ('확정', '추정', '전망')),
  -- I-5. 주의점 없는 Finding은 없다.
  --
  -- cardinality를 쓰는 이유 -- array_length('{}', 1)은 0이 아니라 NULL이고,
  -- CHECK는 NULL을 통과시킨다. array_length로 적으면 제약이 있는 것처럼 보이면서
  -- 빈 배열을 그대로 받는다.
  CONSTRAINT finding_caveats_check CHECK (cardinality(caveats) >= 1),
  -- I-1. 계산 참조 없는 수치를 서술에 담을 수 없다.
  CONSTRAINT finding_refs_check CHECK (cardinality(computation_ids) >= 1)
);

-- 보고하지 않은 지표와 그 이유.
--
-- 빠뜨린 것과 뺀 것을 구분하기 위해 남긴다 -- "왜 이 지표의 Finding이 없나"에
-- 대한 답이 기록 안에 있어야 한다.
CREATE TABLE finding_omission (
  id            bigserial PRIMARY KEY,
  run_id        bigint NOT NULL REFERENCES computation_run (id),
  indicator_key text   NOT NULL,
  reason        text   NOT NULL,

  CONSTRAINT finding_omission_run_indicator_key UNIQUE (run_id, indicator_key)
);

-- Finding도 불변이다. 게시된 뒤 서술이 바뀌면 DELIVERY와 어긋난다(I-5).
CREATE TRIGGER finding_no_change
  BEFORE UPDATE OR DELETE ON finding
  FOR EACH ROW EXECUTE FUNCTION computation_immutable();

CREATE TRIGGER finding_omission_no_change
  BEFORE UPDATE OR DELETE ON finding_omission
  FOR EACH ROW EXECUTE FUNCTION computation_immutable();
