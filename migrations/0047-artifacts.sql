ALTER TABLE artifacts ADD COLUMN publisher_sha256 text;
ALTER TYPE release_channel ADD VALUE IF NOT EXISTS 'development';
CREATE FUNCTION guard_release_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (OLD.project_id,OLD.channel,OLD.version) IS DISTINCT FROM (NEW.project_id,NEW.channel,NEW.version) AND EXISTS(SELECT 1 FROM artifacts WHERE release_id=OLD.id) THEN
 RAISE EXCEPTION 'Existing release artifact identity is immutable';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_release BEFORE UPDATE ON releases FOR EACH ROW EXECUTE FUNCTION guard_release_identity();
