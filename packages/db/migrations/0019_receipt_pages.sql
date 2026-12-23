CREATE TABLE receipt_pages (
 expense_id uuid NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
 page integer NOT NULL CHECK(page BETWEEN 2 AND 5),
 image bytea NOT NULL,
 mime text NOT NULL,
 PRIMARY KEY(expense_id,page)
);
