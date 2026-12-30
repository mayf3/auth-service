-- CTR-HWI-AUTH-004. Existing audit rows are immutable. Any collision aborts
-- the complete migration. Ordinary authentication events remain unaffected.
BEGIN;
LOCK TABLE "auth_security_audits" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM "auth_security_audits"
    WHERE "event_type" = 'hwi.confirm' AND "result" = 'success'
      AND ("user_id" IS NULL OR details->>'key_hash' IS NULL
        OR details->>'challenge_hash' IS NULL OR details->>'issuer' IS NULL
        OR details->>'confirmation' IS NULL)
  ) THEN
    RAISE EXCEPTION 'Incomplete confirmation audit';
  END IF;
END $$;

CREATE UNIQUE INDEX "hwi_key_unique"
  ON "auth_security_audits" (user_id, (details->>'key_hash'))
  WHERE event_type = 'hwi.confirm' AND result = 'success';
CREATE UNIQUE INDEX "hwi_challenge_unique"
  ON "auth_security_audits" ((details->>'challenge_hash'))
  WHERE event_type = 'hwi.confirm' AND result = 'success';
CREATE UNIQUE INDEX "hwi_confirmation_unique"
  ON "auth_security_audits" ((details->>'issuer'), (details->>'confirmation'))
  WHERE event_type = 'hwi.confirm' AND result = 'success';
COMMIT;
