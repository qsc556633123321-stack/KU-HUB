CREATE TABLE admin_factors (
 admin_id uuid PRIMARY KEY REFERENCES admins ON DELETE CASCADE,
 secret text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 verified_at timestamptz,
 last_counter bigint NOT NULL DEFAULT -1,
 recovery text[] NOT NULL DEFAULT '{}'
);
ALTER TABLE sessions ADD COLUMN mfa_at timestamptz;
-- Require fresh authentication after the migration even for optional roles.
DELETE FROM sessions;
CREATE FUNCTION admin_security_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.password_hash<>OLD.password_hash OR NEW.role<>OLD.role OR NEW.disabled_at IS DISTINCT FROM OLD.disabled_at THEN
  DELETE FROM sessions WHERE admin_id=NEW.id;
  DELETE FROM admin_factors WHERE admin_id=NEW.id AND verified_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER admin_security_changed AFTER UPDATE ON admins FOR EACH ROW EXECUTE FUNCTION admin_security_change();
