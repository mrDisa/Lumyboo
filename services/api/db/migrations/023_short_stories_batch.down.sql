-- Foreign keys refuse rollback when reading data references these editions.
BEGIN;
DELETE FROM book_versions WHERE book_id='pg-14407' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14814' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14837' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14220' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-15077' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14877' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14872' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-15137' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-14797' AND version='1' AND published_at IS NULL;
DELETE FROM book_versions WHERE book_id='pg-15234' AND version='1' AND published_at IS NULL;
COMMIT;
