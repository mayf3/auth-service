-- Extend svc-workflow audience accepted_principal_types from ['agent'] to
-- ['agent', 'service'] so svc-workflow can authenticate as a SERVICE principal
-- (agent_id = null, scope = workflow.execute) for OWNER_FOLLOWUP and unified
-- service-to-service notifications while preserving backward compatibility for
-- existing agent principals.
--
-- Note: auth_audiences.version represents the V1 audience schema version and
-- MUST remain 1 (findV1AudienceMismatch enforces actual.version === 1).
--
-- Idempotent & fail-closed:
--   - ['agent'], version=1            -> update to ['agent', 'service'], keep version=1
--   - ['agent', 'service'], version=1 -> no-op
--   - ['agent', 'service'], version=2 -> repair version back to 1 (self-heal prior bump)
--   - missing or unexpected state     -> RAISE EXCEPTION

DO $$
DECLARE
  v_types   TEXT[];
  v_version INTEGER;
BEGIN
  SELECT accepted_principal_types, version
    INTO v_types, v_version
  FROM auth_audiences
  WHERE audience_id = 'svc-workflow'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AUDIENCE_NOT_FOUND: svc-workflow does not exist in auth_audiences';
  END IF;

  IF v_types = ARRAY['agent', 'service'] THEN
    IF v_version = 1 THEN
      RAISE NOTICE 'AUDIENCE_ALREADY_UP_TO_DATE: svc-workflow already accepts [agent, service] (version=1)';
      RETURN;
    ELSIF v_version = 2 THEN
      UPDATE auth_audiences
      SET version = 1,
          updated_at = CURRENT_TIMESTAMP
      WHERE audience_id = 'svc-workflow';
      RAISE NOTICE 'AUDIENCE_VERSION_REPAIRED: svc-workflow version reset from 2 to 1';
      RETURN;
    ELSE
      RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_VERSION: svc-workflow version=% (expected 1)', v_version;
    END IF;
  END IF;

  IF v_types IS DISTINCT FROM ARRAY['agent'] THEN
    RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_STATE: svc-workflow accepted_principal_types=% (expected [agent] or [agent, service])', v_types;
  END IF;

  IF v_version <> 1 THEN
    RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_VERSION: svc-workflow version=% (expected 1)', v_version;
  END IF;

  UPDATE auth_audiences
  SET accepted_principal_types = ARRAY['agent', 'service'],
      updated_at = CURRENT_TIMESTAMP
  WHERE audience_id = 'svc-workflow';

  RAISE NOTICE 'AUDIENCE_UPDATED: svc-workflow accepted_principal_types updated from [agent] to [agent, service] (version=1 preserved)';
END;
$$;
