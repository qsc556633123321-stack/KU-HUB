CREATE TABLE members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 subject uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 username text UNIQUE NOT NULL CHECK(username=lower(username)),
 email text UNIQUE NOT NULL CHECK(email=lower(email)),
 display_name text NOT NULL,
 password_hash text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended','locked','pending_delete','deleted')),
 language text NOT NULL DEFAULT 'zh-TW',
 timezone text NOT NULL DEFAULT 'Asia/Taipei',
 avatar text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 verified_at timestamptz,
 last_login_at timestamptz,
 terms_version text NOT NULL DEFAULT '4.2',
 privacy_version text NOT NULL DEFAULT '4.2',
 delete_at timestamptz,
 mfa_secret text,
 setup_secret text,
 setup_until timestamptz,
 last_counter bigint NOT NULL DEFAULT -1,
 recovery text[] NOT NULL DEFAULT '{}'
);
CREATE INDEX members_status ON members(status,created_at);
CREATE TABLE member_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES members,
 token_hash text UNIQUE NOT NULL,
 agent text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_used_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz
);
CREATE INDEX member_session_lookup ON member_sessions(member_id,expires_at);
CREATE TABLE member_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES members,
 action text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX member_history ON member_events(member_id,created_at DESC);
CREATE TABLE member_challenges (
 member_id uuid NOT NULL REFERENCES members,
 purpose text NOT NULL CHECK(purpose IN ('verify','email','reset')),
 token_hash text UNIQUE NOT NULL,
 email text NOT NULL,
 expires_at timestamptz NOT NULL,
 PRIMARY KEY(member_id,purpose)
);
CREATE TABLE member_limits (
 bucket text PRIMARY KEY,
 attempts integer NOT NULL,
 until_at timestamptz NOT NULL
);
CREATE INDEX member_limits_expiry ON member_limits(until_at);
