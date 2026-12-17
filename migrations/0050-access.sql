CREATE TABLE access_programs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products,
 name text NOT NULL, status text NOT NULL CHECK(status IN ('draft','recruiting','active','closed','archived')), platforms text[] NOT NULL,
 channel text NOT NULL CHECK(channel IN ('beta','alpha','internal','development')), capacity integer NOT NULL CHECK(capacity>0),
 public boolean NOT NULL, starts timestamptz NOT NULL, ends timestamptz, CHECK(ends>starts),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(product,id)
);
CREATE TABLE access_features (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products, key text NOT NULL,
 name text NOT NULL, description text NOT NULL, category text NOT NULL, development text NOT NULL, testing text NOT NULL,
 deployment text NOT NULL, publication text NOT NULL, mode text NOT NULL, members uuid[] NOT NULL, devices uuid[] NOT NULL,
 platforms text[] NOT NULL, groups text[] NOT NULL, environment text, min_version text, program uuid,
 rollout integer NOT NULL CHECK(rollout BETWEEN 0 AND 100), emergency boolean NOT NULL, upgrade boolean NOT NULL,
 starts timestamptz NOT NULL, ends timestamptz, CHECK(ends>starts), UNIQUE(product,key),
 FOREIGN KEY(product,program) REFERENCES access_programs(product,id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE access_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products,
 key text NOT NULL,version integer NOT NULL, name text NOT NULL, period text NOT NULL, price numeric(14,2) CHECK(price>=0),
 currency text, device_limit integer NOT NULL CHECK(device_limit>=0), quota integer CHECK(quota>=0), trial_days integer NOT NULL,
 public boolean NOT NULL, available boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(product,key,version), UNIQUE(product,id)
);
CREATE TABLE access_plan_features (
 product text NOT NULL, plan uuid NOT NULL, feature text NOT NULL,
 PRIMARY KEY(product,plan,feature), FOREIGN KEY(product,plan) REFERENCES access_plans(product,id),
 FOREIGN KEY(product,feature) REFERENCES access_features(product,key)
);
CREATE TABLE access_licenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product text NOT NULL REFERENCES ku_products,
 kind text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','revoked')),
 plan uuid, program uuid, member_id uuid REFERENCES members, digest text NOT NULL UNIQUE, mask text NOT NULL,
 max_uses int NOT NULL CHECK(max_uses>0), uses int NOT NULL DEFAULT 0 CHECK(uses BETWEEN 0 AND max_uses),
 days int CHECK(days>0), activated_at timestamptz, starts timestamptz NOT NULL, ends timestamptz, CHECK(ends>starts),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz, revoke_reason text, UNIQUE(product,id), CHECK((plan IS NULL)<>(program IS NULL)),
 FOREIGN KEY(product,plan) REFERENCES access_plans(product,id), FOREIGN KEY(product,program) REFERENCES access_programs(product,id)
);
CREATE TABLE access_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products, member_id uuid NOT NULL REFERENCES members,
 source text NOT NULL CHECK(source IN ('trial','manual','license')), plan uuid, feature text, group_key text, license uuid, trial_key text,
 status text NOT NULL CHECK(status IN ('trialing','active','suspended','cancelled','revoked')),
 starts timestamptz NOT NULL, ends timestamptz, CHECK(ends>starts), created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, revoke_reason text,
 UNIQUE(product,license,member_id), UNIQUE(product,member_id,trial_key),
 CHECK(num_nonnulls(plan,feature,group_key)=1), FOREIGN KEY(product,plan) REFERENCES access_plans(product,id),
 FOREIGN KEY(product,feature) REFERENCES access_features(product,key), FOREIGN KEY(product,license) REFERENCES access_licenses(product,id)
);
CREATE TABLE access_applications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products, member_id uuid NOT NULL REFERENCES members,
 program uuid NOT NULL, license uuid, status text NOT NULL CHECK(status IN ('approved','pending','waitlisted','revoked')),
 feedback text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, revoke_reason text,
 FOREIGN KEY(product,program) REFERENCES access_programs(product,id), UNIQUE(product,program,member_id),
 FOREIGN KEY(product,license) REFERENCES access_licenses(product,id)
);
CREATE INDEX access_beta_owner ON access_applications(member_id,product);
CREATE TABLE access_devices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products, member_id uuid NOT NULL REFERENCES members,
 name text NOT NULL, platform text NOT NULL, version text NOT NULL, public_key text NOT NULL, status text NOT NULL DEFAULT 'active',
 created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz, revoke_reason text, UNIQUE(product,public_key)
);
CREATE INDEX access_devices_owner ON access_devices(member_id,product);
CREATE TABLE access_proofs (
 nonce text PRIMARY KEY, product text NOT NULL REFERENCES ku_products, member_id uuid NOT NULL REFERENCES members,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '120 seconds'
);
CREATE TABLE access_audits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), product text NOT NULL REFERENCES ku_products, actor uuid NOT NULL,
 source text NOT NULL, action text NOT NULL, reason text NOT NULL, target text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_audit_time ON access_audits(product,created_at DESC);
