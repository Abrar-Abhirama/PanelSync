ALTER TABLE "Source" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en';

INSERT INTO "Source" ("key", "name", "language", "priority")
VALUES ('komikindo', 'KomikIndo', 'id', 5)
ON CONFLICT ("key") DO UPDATE SET "language" = 'id';
