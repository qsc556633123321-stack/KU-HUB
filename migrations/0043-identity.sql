CREATE TABLE ku_clients (
 id text PRIMARY KEY, name text NOT NULL, product text UNIQUE NOT NULL,
 kind text NOT NULL CHECK(kind IN ('web','public','native')), secret text,
 redirects text[] NOT NULL, logouts text[] NOT NULL, scopes text[] NOT NULL,
 enabled boolean NOT NULL DEFAULT true, last_used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), CHECK ((kind='web')=(secret IS NOT NULL))
);
CREATE TABLE ku_grants (
 id text PRIMARY KEY, member_id uuid NOT NULL REFERENCES members,
 client_id text NOT NULL REFERENCES ku_clients, scope text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX ku_grant_user ON ku_grants(member_id,client_id);
CREATE TABLE ku_objects (
 model text NOT NULL, key text NOT NULL, uid text, grant_key text, subject text,
 client_id text, data text NOT NULL, consumed bigint, expires_at timestamptz NOT NULL,
 PRIMARY KEY(model,key)
);
CREATE INDEX ku_uid ON ku_objects(uid);
CREATE INDEX ku_family ON ku_objects(grant_key);
CREATE INDEX ku_expiry ON ku_objects(expires_at);
CREATE TABLE ku_links (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES members,
 product text NOT NULL REFERENCES ku_clients(product), local_id text NOT NULL,
 fallback boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz,
 UNIQUE(product,local_id), UNIQUE(member_id,product)
);
CREATE TABLE ku_pending (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid NOT NULL REFERENCES members,
 product text NOT NULL REFERENCES ku_clients(product), local_id text NOT NULL,
 grant_id text NOT NULL REFERENCES ku_grants ON DELETE CASCADE,
 fallback boolean NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 UNIQUE(member_id,product)
);
