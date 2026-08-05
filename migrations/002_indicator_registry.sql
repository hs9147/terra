-- T-4 Indicator Registry
--
-- I-4("지표 정의 변경으로 과거 실행을 소급 재해석하지 않는다")를 스키마가 강제한다.
-- 정의를 바꾸는 유일한 경로는 새 버전 행을 만드는 것이다 -- 기존 행은 고칠 수도
-- 지울 수도 없다.

CREATE TABLE indicator (
  key        text PRIMARY KEY,
  name       text        NOT NULL,
  capital    text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE indicator_version (
  id              bigserial PRIMARY KEY,
  indicator_key   text        NOT NULL REFERENCES indicator (key),
  version         int         NOT NULL,
  definition      text        NOT NULL,
  required_events text[]      NOT NULL DEFAULT '{}',
  -- 최소 집계 단위. 이 수 미만이면 그 단위로 보고하지 않는다(I-6 / P-1).
  min_aggregation int         NOT NULL,
  caveats         text[]      NOT NULL DEFAULT '{}',

  -- 지표 정의의 일부가 terra 밖에 있는 경우 그 규칙과 묶인 계약 버전을 담는다.
  -- 자문 채택률이 그렇다 -- 판정은 society가 하고 terra는 받아 적는다.
  -- 규칙이 바뀌면 dataschema 버전이 올라가고 이 지표도 새 버전이 된다.
  upstream_rule    jsonb,
  bound_dataschema text,

  definition_hash text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT indicator_version_seq_key UNIQUE (indicator_key, version),
  -- 같은 정의를 다시 등록해도 새 버전이 생기지 않는다.
  CONSTRAINT indicator_version_hash_key UNIQUE (indicator_key, definition_hash)
);

CREATE INDEX indicator_version_bound_idx ON indicator_version (bound_dataschema)
  WHERE bound_dataschema IS NOT NULL;

-- 불변 강제. 애플리케이션의 관례가 아니라 제약이다.
CREATE FUNCTION indicator_version_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'indicator_version은 불변이다 (I-4). 정의를 바꾸려면 새 버전을 만든다.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER indicator_version_no_change
  BEFORE UPDATE OR DELETE ON indicator_version
  FOR EACH ROW EXECUTE FUNCTION indicator_version_immutable();
