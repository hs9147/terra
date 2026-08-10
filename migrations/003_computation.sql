-- T-5 Computation Engine
--
-- I-3("동일 입력 스냅샷·동일 지표 버전이면 동일 runHash")과 D-7(마감 규칙)을
-- 담는다. 과거 실행은 고칠 수 없다 -- 관측 시스템이 자기 과거를 조용히 고쳐 쓰면
-- I-5의 신뢰가 무너진다.

CREATE TABLE computation_run (
  id           bigserial PRIMARY KEY,
  period_start timestamptz NOT NULL,
  period_end   timestamptz NOT NULL,
  -- 마감 시각 W. 이 시각까지 time <= W인 수신분만 입력이다.
  watermark    timestamptz NOT NULL,
  run_hash     text        NOT NULL,
  -- 입력 고정의 기록 -- watermark · 건수 · 집합 해시.
  input_snapshot jsonb     NOT NULL,

  -- 정정 이력. 지연 도착분이 있는 실행은 이전 실행을 참조해 무엇이 바뀌었는지
  -- 남긴다. 이전 실행의 run_hash와 결과는 변경하지 않는다.
  previous_run_id    bigint REFERENCES computation_run (id),
  late_arrival_count int    NOT NULL DEFAULT 0,

  created_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT computation_run_period_hash_key UNIQUE (period_start, period_end, run_hash)
);

CREATE TABLE computation (
  id                bigserial PRIMARY KEY,
  run_id            bigint NOT NULL REFERENCES computation_run (id),
  indicator_key     text   NOT NULL,
  indicator_version int    NOT NULL,
  value             jsonb  NOT NULL,
  -- 최소 집계 단위 판정의 근거. 미달 시 처리는 T-6이 한다.
  input_count       int    NOT NULL,

  CONSTRAINT computation_run_indicator_key UNIQUE (run_id, indicator_key),
  -- 계산이 참조한 지표 버전이 실재해야 한다. 정의 없는 수치를 남기지 않는다.
  CONSTRAINT computation_indicator_version_fk
    FOREIGN KEY (indicator_key, indicator_version)
    REFERENCES indicator_version (indicator_key, version)
);

-- 실행 이력은 불변이다. indicator_version과 같은 이유다(I-3 · I-4).
CREATE FUNCTION computation_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '실행 이력은 불변이다 (I-3). 과거 실행을 고쳐 쓰지 않는다.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER computation_run_no_change
  BEFORE UPDATE OR DELETE ON computation_run
  FOR EACH ROW EXECUTE FUNCTION computation_immutable();

CREATE TRIGGER computation_no_change
  BEFORE UPDATE OR DELETE ON computation
  FOR EACH ROW EXECUTE FUNCTION computation_immutable();
