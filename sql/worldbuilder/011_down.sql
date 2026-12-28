BEGIN;
SELECT pg_advisory_xact_lock(hashtext('worldbuilder-migrations'));
DO $$ BEGIN
 IF EXISTS(SELECT FROM worldbuilder.private_draft) THEN RAISE EXCEPTION 'retain private drafts and deletion history'; END IF;
END $$;
DROP TABLE worldbuilder.private_draft;
DROP FUNCTION worldbuilder.guard_private_draft();
DELETE FROM worldbuilder.schema_version WHERE version=11;
COMMIT;
