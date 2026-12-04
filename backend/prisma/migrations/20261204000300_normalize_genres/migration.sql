-- One spelling per genre: "_" -> " ", first letter of every word (also after "-") upper case,
-- duplicates removed, first-seen order kept. Same rule as normalizeGenre() in scraper/match.js.
CREATE FUNCTION normalize_genre_tmp(g TEXT) RETURNS TEXT LANGUAGE SQL IMMUTABLE AS $$
    SELECT string_agg(
        (SELECT string_agg(upper(left(p, 1)) || substr(p, 2), '-' ORDER BY o2)
           FROM unnest(string_to_array(w, '-')) WITH ORDINALITY AS t2(p, o2)),
        ' ' ORDER BY o1)
    FROM unnest(string_to_array(regexp_replace(trim(replace(g, '_', ' ')), '\s+', ' ', 'g'), ' ')) WITH ORDINALITY AS t1(w, o1)
$$;

UPDATE "Comic" SET "genres" = ARRAY(
    SELECT n FROM (
        SELECT normalize_genre_tmp(x) AS n, min(ord) AS o
        FROM unnest("genres") WITH ORDINALITY AS u(x, ord)
        GROUP BY 1
    ) q WHERE n IS NOT NULL AND n <> '' ORDER BY o
)
WHERE cardinality("genres") > 0;

DROP FUNCTION normalize_genre_tmp(TEXT);
