CREATE TABLE ku_mail (
 id uuid PRIMARY KEY,
 dedup text NOT NULL UNIQUE,
 payload text,
 challenge text,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','sending','retry','failed','sent','expired')),
 attempts integer NOT NULL DEFAULT 0,
 next_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 sent_at timestamptz,
 lease uuid,
 failure text
);
CREATE INDEX ku_mail_due ON ku_mail(next_at) WHERE status IN ('pending','retry','sending');
CREATE TABLE ku_jobs (
 job text PRIMARY KEY,
 last_completed_at timestamptz NOT NULL
);
