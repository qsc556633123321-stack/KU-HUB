CREATE TABLE access_releases (
 release_id uuid PRIMARY KEY REFERENCES releases ON DELETE CASCADE,
 product text NOT NULL REFERENCES ku_products,
 feature text,program uuid,
 CHECK(num_nonnulls(feature,program)>0),
 FOREIGN KEY(product,feature) REFERENCES access_features(product,key),
 FOREIGN KEY(product,program) REFERENCES access_programs(product,id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE access_usage (
 member_id uuid NOT NULL REFERENCES members,
 product text NOT NULL REFERENCES ku_products,
 feature text NOT NULL, operation uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(member_id,product,feature,operation)
);
