-- Foreign keys refuse rollback when reading data references these editions.
BEGIN;
DELETE FROM book_versions WHERE book_id='pg-1342' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-161' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-244' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-1695' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-621' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-1661' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-3289' AND version='1' AND published_at IS NULL;
COMMIT;
