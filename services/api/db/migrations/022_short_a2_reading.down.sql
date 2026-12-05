-- Foreign keys refuse rollback when reading data references these editions.
BEGIN;
DELETE FROM book_versions WHERE book_id='pg-14848' AND version='1' AND published_at IS NULL;
COMMIT;
