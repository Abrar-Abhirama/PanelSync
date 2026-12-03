-- Multi-source redesign: one Comic, many SourceComic. Existing rows are moved, not dropped,
-- so users, bookmarks, progress and history survive.

-- 1. Sources
CREATE TABLE "Source" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "health" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "lastOkAt" TIMESTAMP(3),
    "lastCheckAt" TIMESTAMP(3),
    "lastError" TEXT,
    "blockedUntil" TIMESTAMP(3),
    "syncRequestedAt" TIMESTAMP(3),
    CONSTRAINT "Source_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Source_key_key" ON "Source"("key");
INSERT INTO "Source" ("key", "name", "enabled", "priority") VALUES
    ('asura', 'Asura Scans', true, 20),
    ('vortex', 'Vortex Scans', true, 10),
    ('mangadex', 'MangaDex', false, 0);

-- 2. SourceComic, filled from the old Comic.sourceId / sourceName
CREATE TABLE "SourceComic" (
    "id" SERIAL NOT NULL,
    "comicId" INTEGER NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "sourceComicId" TEXT NOT NULL,
    "url" TEXT,
    "title" TEXT NOT NULL,
    "latestChapter" DOUBLE PRECISION,
    "needsSync" BOOLEAN NOT NULL DEFAULT true,
    "lastSyncedAt" TIMESTAMP(3),
    CONSTRAINT "SourceComic_pkey" PRIMARY KEY ("id")
);
INSERT INTO "SourceComic" ("comicId", "sourceId", "sourceComicId", "title")
SELECT c."id",
       s."id",
       -- Asura ids looked like "asura-<slug>-<8 hex url token>"; the token rotates, keep the slug only
       CASE WHEN s."key" = 'asura'
            THEN regexp_replace(regexp_replace(c."sourceId", '^asura-', ''), '-[0-9a-f]{8}$', '')
            ELSE c."sourceId" END,
       c."title"
FROM "Comic" c
JOIN "Source" s ON s."key" = CASE WHEN c."sourceName" = 'MangaDex' THEN 'mangadex' ELSE 'asura' END
WHERE c."sourceId" IS NOT NULL
ON CONFLICT DO NOTHING;
-- Comics without a source (seed data) get nothing; they are removed below.

-- 3. Chapters now hang off SourceComic
ALTER TABLE "Chapter" ADD COLUMN "sourceComicId" INTEGER;
ALTER TABLE "Chapter" ADD COLUMN "sourceChapterId" TEXT;
ALTER TABLE "Chapter" ADD COLUMN "url" TEXT;
ALTER TABLE "Chapter" ADD COLUMN "releasedAt" TIMESTAMP(3);
ALTER TABLE "Chapter" ADD COLUMN "pagesFetchedAt" TIMESTAMP(3);
ALTER TABLE "Chapter" RENAME COLUMN "chapterNumber" TO "number";

UPDATE "Chapter" ch
SET "sourceComicId" = sc."id",
    "url" = ch."sourceUrl",
    "sourceChapterId" = CASE WHEN s."key" = 'asura'
                             THEN regexp_replace(COALESCE(ch."sourceUrl", ch."sourceId", ch."id"::text), '^.*/', '')
                             ELSE COALESCE(ch."sourceId", ch."id"::text) END
FROM "SourceComic" sc
JOIN "Source" s ON s."id" = sc."sourceId"
WHERE sc."comicId" = ch."comicId";

DELETE FROM "Chapter" WHERE "sourceComicId" IS NULL;
-- Two old rows could map to the same new key; keep the oldest.
DELETE FROM "Chapter" a USING "Chapter" b
WHERE a."sourceComicId" = b."sourceComicId" AND a."sourceChapterId" = b."sourceChapterId" AND a."id" > b."id";

ALTER TABLE "Chapter" ALTER COLUMN "sourceComicId" SET NOT NULL;
ALTER TABLE "Chapter" ALTER COLUMN "sourceChapterId" SET NOT NULL;
ALTER TABLE "Chapter" DROP CONSTRAINT "Chapter_comicId_fkey";
DROP INDEX IF EXISTS "Chapter_sourceId_key";
ALTER TABLE "Chapter" DROP COLUMN "comicId",
                      DROP COLUMN "sourceId",
                      DROP COLUMN "sourceUrl",
                      DROP COLUMN "releaseDate",
                      DROP COLUMN "translator";

-- Pages: remove duplicates created by the old check-then-insert race, then enforce uniqueness.
DELETE FROM "Page" a USING "Page" b
WHERE a."chapterId" = b."chapterId" AND a."pageNumber" = b."pageNumber" AND a."id" > b."id";
UPDATE "Chapter" SET "pagesFetchedAt" = CURRENT_TIMESTAMP WHERE "id" IN (SELECT DISTINCT "chapterId" FROM "Page");

-- 4. Comic: drop per-source columns, add matching + "latest" columns
DELETE FROM "Comic" WHERE "id" NOT IN (SELECT "comicId" FROM "SourceComic");
DROP INDEX IF EXISTS "Comic_sourceId_key";
ALTER TABLE "Comic" DROP COLUMN "sourceId",
                    DROP COLUMN "sourceName",
                    DROP COLUMN "serialization";
ALTER TABLE "Comic" ADD COLUMN "matchKeys" TEXT[];
ALTER TABLE "Comic" ADD COLUMN "latestChapter" DOUBLE PRECISION;
ALTER TABLE "Comic" ADD COLUMN "lastChapterAt" TIMESTAMP(3);
ALTER TABLE "Comic" ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
-- Same normalization as scraper/match.js normalizeTitle()
UPDATE "Comic" SET "matchKeys" = ARRAY[trim(regexp_replace(lower("title"), '[^a-z0-9]+', ' ', 'g'))];
UPDATE "Comic" c SET "latestChapter" = x.n, "lastChapterAt" = x.t
FROM (SELECT sc."comicId", max(ch."number") AS n, max(ch."createdAt") AS t
      FROM "Chapter" ch JOIN "SourceComic" sc ON sc."id" = ch."sourceComicId"
      GROUP BY sc."comicId") x
WHERE x."comicId" = c."id";
UPDATE "SourceComic" sc SET "latestChapter" = x.n
FROM (SELECT "sourceComicId", max("number") AS n FROM "Chapter" GROUP BY "sourceComicId") x
WHERE x."sourceComicId" = sc."id";

-- 5. Reading progress keeps the chapter number so it survives a source switch
ALTER TABLE "ReadingProgress" ADD COLUMN "chapterNumber" DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE "ReadingProgress" rp SET "chapterNumber" = ch."number" FROM "Chapter" ch WHERE ch."id" = rp."chapterId";
ALTER TABLE "ReadingProgress" ALTER COLUMN "chapterNumber" DROP DEFAULT;

-- History: one row per (user, chapter), newest readAt wins
DELETE FROM "ReadingHistory" a USING "ReadingHistory" b
WHERE a."userId" = b."userId" AND a."chapterId" = b."chapterId"
  AND (a."readAt" < b."readAt" OR (a."readAt" = b."readAt" AND a."id" < b."id"));

-- 6. New tables
CREATE TABLE "ScrapeRun" (
    "id" SERIAL NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "itemsSeen" INTEGER NOT NULL DEFAULT 0,
    "itemsNew" INTEGER NOT NULL DEFAULT 0,
    "errorType" TEXT,
    "error" TEXT,
    CONSTRAINT "ScrapeRun_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Report" (
    "id" SERIAL NOT NULL,
    "chapterId" INTEGER NOT NULL,
    "userId" INTEGER,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- 7. Indexes
CREATE INDEX "Comic_lastChapterAt_idx" ON "Comic"("lastChapterAt");
CREATE INDEX "Comic_matchKeys_idx" ON "Comic" USING GIN ("matchKeys");
CREATE INDEX "Comic_genres_idx" ON "Comic" USING GIN ("genres");
CREATE UNIQUE INDEX "SourceComic_sourceId_sourceComicId_key" ON "SourceComic"("sourceId", "sourceComicId");
CREATE INDEX "SourceComic_comicId_idx" ON "SourceComic"("comicId");
CREATE INDEX "SourceComic_needsSync_idx" ON "SourceComic"("needsSync");
CREATE UNIQUE INDEX "Chapter_sourceComicId_sourceChapterId_key" ON "Chapter"("sourceComicId", "sourceChapterId");
CREATE INDEX "Chapter_sourceComicId_number_idx" ON "Chapter"("sourceComicId", "number");
CREATE UNIQUE INDEX "Page_chapterId_pageNumber_key" ON "Page"("chapterId", "pageNumber");
CREATE INDEX "ReadingProgress_userId_updatedAt_idx" ON "ReadingProgress"("userId", "updatedAt");
CREATE UNIQUE INDEX "ReadingHistory_userId_chapterId_key" ON "ReadingHistory"("userId", "chapterId");
CREATE INDEX "ReadingHistory_userId_comicId_idx" ON "ReadingHistory"("userId", "comicId");
CREATE INDEX "ReadingHistory_readAt_idx" ON "ReadingHistory"("readAt");
CREATE INDEX "ScrapeRun_sourceId_startedAt_idx" ON "ScrapeRun"("sourceId", "startedAt");
CREATE INDEX "Report_resolvedAt_idx" ON "Report"("resolvedAt");

-- 8. Foreign keys
ALTER TABLE "SourceComic" ADD CONSTRAINT "SourceComic_comicId_fkey" FOREIGN KEY ("comicId") REFERENCES "Comic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SourceComic" ADD CONSTRAINT "SourceComic_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Chapter" ADD CONSTRAINT "Chapter_sourceComicId_fkey" FOREIGN KEY ("sourceComicId") REFERENCES "SourceComic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScrapeRun" ADD CONSTRAINT "ScrapeRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Source"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Report" ADD CONSTRAINT "Report_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Report" ADD CONSTRAINT "Report_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
