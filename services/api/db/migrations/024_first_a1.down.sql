-- Foreign keys refuse rollback when reading data references these editions.
BEGIN;
DELETE FROM book_versions WHERE book_id='bd-a-very-busy-day' AND version='1' AND published_at IS NULL;
COMMIT;
