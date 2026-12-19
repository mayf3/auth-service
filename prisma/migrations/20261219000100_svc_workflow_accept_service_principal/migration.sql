-- Extend svc-workflow audience accepted_principal_types from ['agent'] to
-- ['agent', 'service'] so svc-workflow can authenticate as a SERVICE principal
-- (agent_id = null, scope = workflow.execute) for OWNER_FOLLOWUP and unified
-- service-to-service notifications while preserving backward compatibility for
-- existing agent principals.
--
-- Idempotent & fail-closed:
--   - ['agent']            -> update to ['agent', 'service'], version + 1
--   - ['agent', 'service'] -> no-op
--   - missing or unexpected state -> RAISE EXCEPTION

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
    RAISE NOTICE 'AUDIENCE_ALREADY_UP_TO_DATE: svc-workflow already accepts [agent, service] (version=%)', v_version;
    RETURN;
  END IF;

  IF v_types IS DISTINCT FROM ARRAY['agent'] THEN
    RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_STATE: svc-workflow accepted_principal_types=% (expected [agent] or [agent, service])', v_types;
  END IF;

  UPDATE auth_audiences
  SET accepted_principal_types = ARRAY['agent', 'service'],
      version = version + 1,
      updated_at = CURRENT_TIMESTAMP
  WHERE audience_id = 'svc-workflow';

  RAISE NOTICE 'AUDIENCE_UPDATED: svc-workflow accepted_principal_types updated from [agent] to [agent, service] (version=% -> %)', v_version, v_version + 1;
END;
$$;
