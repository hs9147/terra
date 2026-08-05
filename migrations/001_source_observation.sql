-- T-3 Source · Observation Store
--
-- I-2("출처 없는 관측치는 저장하지 않는다")를 스키마가 강제한다. 애플리케이션이
-- 지키는 규칙이 아니라 제약이다.

-- SOURCE.kind는 처음부터 세 값을 둔다. 지금 쓰는 것은 federation_event뿐이고
-- repo_aggregate는 T-8에서 채운다 -- 나중에 열거를 넓히는 마이그레이션보다 싸다.
CREATE TYPE source_kind AS ENUM ('federation_event', 'repo_aggregate', 'public_doc');

CREATE TABLE source (
  id           bigserial PRIMARY KEY,
  kind         source_kind  NOT NULL,
  publisher    text         NOT NULL,
  event_id     text         NOT NULL,
  content_hash text         NOT NULL,
  occurred_at  timestamptz  NOT NULL,
  received_at  timestamptz  NOT NULL DEFAULT now(),

  -- 멱등을 애플리케이션이 아니라 스키마가 강제한다(T-2-①).
  CONSTRAINT source_event_id_key UNIQUE (event_id)
);

CREATE TABLE observation (
  id          bigserial PRIMARY KEY,
  -- I-2의 스키마 강제. NOT NULL + FK.
  source_id   bigint      NOT NULL REFERENCES source (id),
  metric      text        NOT NULL,
  occurred_at timestamptz NOT NULL,
  period      text,
  -- 아키텍처 §4 ERD는 value를 string으로 그렸으나 연합 이벤트는 구조를 갖는다.
  -- 파생 수치가 아니라 정규화된 관측치를 담는다 -- 파생은 Computation의 몫이다.
  value       jsonb       NOT NULL,
  -- 참여자 축은 하나뿐이다. 평가는 집계로 오고 모집에서 guildPid가 빠졌다.
  party_pid   text,
  participant_pid text
);

CREATE INDEX observation_metric_occurred_idx ON observation (metric, occurred_at);
CREATE INDEX observation_party_idx ON observation (party_pid) WHERE party_pid IS NOT NULL;

-- 거부 기록.
--
-- SOURCE에 넣을 수 없다 -- 거부는 저장 전에 일어나므로 출처가 되지 못한다.
-- 페이로드를 남기지 않는다: 위반 페이로드에는 정의상 본문·실명이 들어 있어
-- 로그에 남기면 거부의 목적 자체가 무너진다. 봉투 메타와 사유 코드, 필드명뿐이다.
CREATE TABLE rejection (
  id            bigserial PRIMARY KEY,
  envelope_id   text,
  envelope_source text,
  envelope_time timestamptz,
  code          text        NOT NULL,
  fields        text[]      NOT NULL DEFAULT '{}',
  received_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX rejection_received_idx ON rejection (received_at);
