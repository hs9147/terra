-- 테스트·심사 발신 분리 (5차 답변 R5-1)
--
-- 리허설과 ANS 등록 심사가 실행성 skill을 부르면 그 발신이 SOURCE에 남고
-- 지표 입력이 된다. 소급 삭제를 하지 않는 저장소에서는 받은 뒤 정리하는 방식이
-- 존재하지 않으므로 받기 전에 갈라야 한다.
--
-- 두 열을 함께 두는 이유:
--   dataschema -- 봉투에 실려 온 값 그대로. 출처 증적이다
--   is_test    -- 코어의 판정을 굳힌 것. SQL이 규칙을 다시 구현하지 않게 한다
-- 규칙은 코어(isTestSchema) 한 곳에 있고, 여기 남는 것은 그 판정의 결과다.

ALTER TABLE source
  ADD COLUMN dataschema text    NOT NULL DEFAULT 'society.event/1.0',
  ADD COLUMN is_test    boolean NOT NULL DEFAULT false;

ALTER TABLE rejection
  ADD COLUMN dataschema text,
  ADD COLUMN is_test    boolean NOT NULL DEFAULT false;

-- 계산은 실데이터만 본다. 테스트분은 저장되되 입력에서 빠진다.
CREATE INDEX source_real_idx ON source (occurred_at) WHERE NOT is_test;
CREATE INDEX rejection_real_idx ON rejection (received_at) WHERE NOT is_test;
