-- Private kept drafts. Retain the identity on erasure to reject offline replay.
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('worldbuilder-migrations'));
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM worldbuilder.schema_version WHERE version=10) THEN RAISE EXCEPTION 'apply migration 010 first'; END IF;
END $$;
CREATE TABLE IF NOT EXISTS worldbuilder.private_draft (
 world_id uuid NOT NULL, conversation_id uuid NOT NULL, message_id uuid NOT NULL,
 owner text NOT NULL, id uuid NOT NULL, payload jsonb,
 PRIMARY KEY(world_id,conversation_id,message_id,owner,id),
 FOREIGN KEY(world_id,conversation_id,message_id)
   REFERENCES worldbuilder.conversation_message(world_id,conversation_id,id),
 CHECK (payload IS NULL OR jsonb_typeof(payload)='object')
);
CREATE OR REPLACE FUNCTION worldbuilder.guard_private_draft() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
 IF OLD.payload IS NULL OR NEW.payload IS NOT NULL THEN
   RAISE EXCEPTION 'private drafts only allow erasure';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS private_draft_erase ON worldbuilder.private_draft;
CREATE TRIGGER private_draft_erase BEFORE UPDATE ON worldbuilder.private_draft
 FOR EACH ROW EXECUTE FUNCTION worldbuilder.guard_private_draft();
INSERT INTO worldbuilder.schema_version VALUES(11) ON CONFLICT DO NOTHING;
COMMIT;
