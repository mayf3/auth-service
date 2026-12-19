-- Follow-up repair migration for databases that already applied the earlier
-- 20261219000100_svc_workflow_accept_service_principal migration via Prisma
-- migrate deploy (which bumped auth_audiences.version from 1 to 2).
--
-- Because Prisma does not re-execute an already-applied migration when its SQL
-- is edited in place, this separate migration guarantees that any previously
-- migrated database is repaired back to version = 1 (required by
-- findV1AudienceMismatch), while acting as a clean no-op on fresh databases
-- where 20261219000100 preserved version = 1.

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

  IF v_types IS DISTINCT FROM ARRAY['agent', 'service'] THEN
    RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_STATE: svc-workflow accepted_principal_types=% (expected [agent, service])', v_types;
  END IF;

  IF v_version = 1 THEN
    RAISE NOTICE 'AUDIENCE_VERSION_OK: svc-workflow already at version=1 (no-op)';
    RETURN;
  END IF;

  IF v_version = 2 THEN
    UPDATE auth_audiences
    SET version = 1,
        updated_at = CURRENT_TIMESTAMP
    WHERE audience_id = 'svc-workflow';
    RAISE NOTICE 'AUDIENCE_VERSION_REPAIRED: svc-workflow version reset from 2 to 1';
    RETURN;
  END IF;

  RAISE EXCEPTION 'AUDIENCE_UNEXPECTED_VERSION: svc-workflow version=% (expected 1 or 2)', v_version;
END;
$$;
