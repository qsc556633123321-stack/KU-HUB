CREATE TABLE ku_products (
 id text PRIMARY KEY, name text NOT NULL, enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ku_products(id,name) SELECT product,name FROM ku_clients;
ALTER TABLE ku_links DROP CONSTRAINT ku_links_product_fkey, ADD FOREIGN KEY(product) REFERENCES ku_products;
ALTER TABLE ku_pending DROP CONSTRAINT ku_pending_product_fkey, ADD FOREIGN KEY(product) REFERENCES ku_products;
ALTER TABLE ku_clients DROP CONSTRAINT ku_clients_product_key,
 ADD FOREIGN KEY(product) REFERENCES ku_products,
 ADD COLUMN environment text NOT NULL DEFAULT 'production' CHECK(environment IN ('development','staging','production')),
 ADD COLUMN platform text NOT NULL DEFAULT 'web' CHECK(platform ~ '^[a-z0-9-]{1,32}$'),
 ADD COLUMN rotated_at timestamptz;
CREATE INDEX clients_product ON ku_clients(product,environment,platform);
CREATE FUNCTION ensure_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO ku_products(id,name) VALUES(NEW.product,NEW.name) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER ensure_product BEFORE INSERT ON ku_clients FOR EACH ROW EXECUTE FUNCTION ensure_product();
ALTER TABLE ku_links ADD COLUMN verified_client text REFERENCES ku_clients ON DELETE SET NULL;
UPDATE ku_links l SET verified_client=c.id FROM ku_clients c WHERE c.product=l.product;
