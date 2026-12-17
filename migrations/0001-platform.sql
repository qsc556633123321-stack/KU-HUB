CREATE TYPE admin_role AS ENUM ('owner', 'admin', 'editor', 'viewer');
CREATE TYPE publication_status AS ENUM ('draft', 'published', 'archived');
CREATE TYPE release_channel AS ENUM ('stable', 'beta', 'alpha', 'internal');
CREATE TYPE audit_outcome AS ENUM ('success', 'failure');

CREATE TABLE admins (
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  password_hash text NOT NULL,
  role admin_role NOT NULL,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE sessions (
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  token_hash text NOT NULL UNIQUE,
  admin_id uuid NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);
CREATE INDEX sessions_admin_id_idx ON sessions (admin_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE login_attempts (
  updated_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  failures integer NOT NULL DEFAULT 0,
  key text PRIMARY KEY
);

CREATE TABLE media (
  deleted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  status publication_status NOT NULL DEFAULT 'draft',
  alt text NOT NULL DEFAULT '',
  size bigint NOT NULL,
  mime_type text NOT NULL,
  key text NOT NULL UNIQUE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

CREATE TABLE categories (
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL UNIQUE,
  id text PRIMARY KEY
);

CREATE TABLE tags (
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL UNIQUE,
  id text PRIMARY KEY
);

CREATE TABLE projects (
  deleted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  sort_order integer NOT NULL DEFAULT 0,
  status publication_status NOT NULL DEFAULT 'draft',
  cover_media_id uuid REFERENCES media(id),
  category_id text REFERENCES categories(id),
  content jsonb NOT NULL,
  id text PRIMARY KEY
);
CREATE INDEX projects_status_published_at_idx ON projects (status, published_at);
CREATE INDEX projects_category_id_idx ON projects (category_id);
CREATE INDEX projects_cover_media_id_idx ON projects (cover_media_id);

CREATE TABLE project_tags (
  tag_id text NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  project_id text NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, tag_id)
);
CREATE INDEX project_tags_tag_id_idx ON project_tags (tag_id);

CREATE TABLE announcements (
  deleted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  status publication_status NOT NULL DEFAULT 'draft',
  pinned boolean NOT NULL DEFAULT false,
  project_id text REFERENCES projects(id),
  category text NOT NULL DEFAULT '',
  body text NOT NULL,
  summary text NOT NULL DEFAULT '',
  title text NOT NULL,
  id text PRIMARY KEY
);
CREATE INDEX announcements_status_published_at_idx ON announcements (status, published_at);
CREATE INDEX announcements_project_id_idx ON announcements (project_id);

CREATE TABLE releases (
  deleted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  status publication_status NOT NULL DEFAULT 'draft',
  force_update boolean NOT NULL DEFAULT false,
  minimum_supported_version text,
  release_notes text NOT NULL DEFAULT '',
  channel release_channel NOT NULL,
  version text NOT NULL,
  project_id text NOT NULL REFERENCES projects(id),
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  CONSTRAINT releases_project_id_version_channel_key UNIQUE (project_id, version, channel)
);
CREATE INDEX releases_status_published_at_idx ON releases (status, published_at);

CREATE TABLE artifacts (
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  external_url text,
  storage_key text,
  sha256 text NOT NULL,
  size bigint NOT NULL,
  mime_type text NOT NULL,
  file_name text NOT NULL,
  architecture text NOT NULL,
  platform text NOT NULL,
  release_id uuid NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  CONSTRAINT artifacts_location_check CHECK (num_nonnulls(storage_key, external_url) = 1)
);
CREATE INDEX artifacts_release_id_idx ON artifacts (release_id);

CREATE TABLE site_settings (
  updated_at timestamptz NOT NULL DEFAULT now(),
  value jsonb NOT NULL,
  key text PRIMARY KEY
);

CREATE TABLE home_sections (
  updated_at timestamptz NOT NULL DEFAULT now(),
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  content jsonb NOT NULL,
  id text PRIMARY KEY
);

CREATE TABLE audit_logs (
  created_at timestamptz NOT NULL DEFAULT now(),
  request_id text NOT NULL,
  outcome audit_outcome NOT NULL,
  summary text NOT NULL,
  target_id text NOT NULL,
  target_type text NOT NULL,
  action text NOT NULL,
  actor_id uuid REFERENCES admins(id) ON DELETE SET NULL,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);
CREATE INDEX audit_logs_actor_id_created_at_idx ON audit_logs (actor_id, created_at);
CREATE INDEX audit_logs_request_id_idx ON audit_logs (request_id);

CREATE TABLE migration_records (
  created_at timestamptz NOT NULL DEFAULT now(),
  checksum text NOT NULL,
  id text PRIMARY KEY
);
