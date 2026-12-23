CREATE TABLE payment_proofs (
 settlement_id uuid PRIMARY KEY REFERENCES settlements(id) ON DELETE CASCADE,
 image bytea NOT NULL, mime text NOT NULL
);
