INSERT INTO "Source" ("key", "name", "language", "priority") VALUES
    ('flame', 'Flame Comics', 'en', 15),
    ('kiryuu', 'Kiryuu', 'id', 8)
ON CONFLICT ("key") DO NOTHING;
