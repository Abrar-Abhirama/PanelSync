-- Typo-tolerant search on titles (pg_trgm is a trusted extension: the database owner may create it).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS "Comic_title_trgm_idx" ON "Comic" USING GIN (lower("title") gin_trgm_ops);

ALTER TABLE "User" ADD COLUMN "sourceOrder" TEXT[];
