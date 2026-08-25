-- T-7 환류 발행 증적
--
-- terra는 society 메시징에 직접 쓰지 않는다(결정서 §7.1 · 아키텍처 검토 v0.2 조치).
-- A2A `message/send`로 보내고 **게시 여부와 대상 채널은 society가 정한다.**
-- 이 표는 그 발신의 증적이다 -- 어떤 Finding이 어떤 발신으로 나가 어떻게 됐는가.
--
-- **미게시도 기록한다.** 안 실린 것을 남기지 않으면 "왜 이 Finding이 채널에 없나"에
-- 답할 자리가 없어지고, terra가 society를 들여다봐야만 알 수 있게 된다 -- 폴링을
-- 두지 않기로 한 판단(T-7)이 거기서 무너진다.

CREATE TABLE delivery (
  id            bigserial PRIMARY KEY,
  finding_id    bigint NOT NULL REFERENCES finding (id),

  kind          text   NOT NULL,
  -- **terra가 생성한다**(3차 답변 R3-4 정정). 환류를 동기 Message 응답으로 받기로
  -- 하면서 A2A Task가 열리지 않게 됐고, 따라서 Task ID를 담을 수 없다.
  bus_event_id  text   NOT NULL,

  -- society의 동기 응답 `{ posted, channelPid, reason }`.
  posted        boolean NOT NULL,
  -- **가명이다.** society가 `base32url(HMAC-SHA256(pepper, "channel:" + channelId)[0..15])`로
  -- 만들어 보내고 terra는 매핑을 갖지 않는다. 이벤트 5종 어디에도 채널 식별자가 없으므로,
  -- 원본을 받으면 terra가 `*Pid` 규약 밖의 식별자를 처음 갖게 된다.
  -- **미게시면 null이다.**
  channel_pid   text,
  reason        text   NOT NULL,

  created_at    timestamptz NOT NULL DEFAULT now(),

  -- 같은 Finding을 두 번 보내지 않는다. society 쪽에도 `DUPLICATE` 사유가 있지만
  -- **보내고 나서 중복임을 듣는 것과 애초에 안 보내는 것은 다르다.**
  CONSTRAINT delivery_finding_once UNIQUE (finding_id),
  CONSTRAINT delivery_bus_event_id UNIQUE (bus_event_id),

  CONSTRAINT delivery_kind_check CHECK (kind IN ('periodic_report', 'threshold_alert')),

  -- **society가 정한 열거 4종이다**(society `work-order.md` §S-11).
  -- 자유 텍스트를 두지 않는 이유가 적혀 있다 -- 사유 문자열에 채널명·파티명이
  -- 섞이면 가명화가 우회된다.
  CONSTRAINT delivery_reason_check CHECK (
    reason IN ('POSTED', 'NO_TARGET_CHANNEL', 'SUPPRESSED_BY_POLICY', 'DUPLICATE')
  ),

  -- 게시됐다면 채널이 있고, 아니면 없다. 둘이 어긋난 행은 증적이 아니라 오해의 근거다.
  CONSTRAINT delivery_posted_channel CHECK (
    (posted AND channel_pid IS NOT NULL AND reason = 'POSTED')
    OR (NOT posted AND channel_pid IS NULL AND reason <> 'POSTED')
  )
);

CREATE INDEX delivery_finding_idx ON delivery (finding_id);

-- 발행 증적도 불변이다. Finding이 불변인 것과 같은 이유이며, 여기서는 한 겹 더 그렇다 --
-- **보낸 사실은 나중에 고쳐 쓸 수 있는 것이 아니다.**
CREATE TRIGGER delivery_no_change
  BEFORE UPDATE OR DELETE ON delivery
  FOR EACH ROW EXECUTE FUNCTION computation_immutable();
