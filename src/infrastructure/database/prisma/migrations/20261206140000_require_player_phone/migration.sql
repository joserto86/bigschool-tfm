DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "players"
        WHERE "phone" IS NULL OR btrim("phone") = ''
    ) THEN
        RAISE EXCEPTION
            'Cannot require players.phone: clean up NULL or empty phone numbers before applying this migration.';
    END IF;

    IF EXISTS (
        SELECT btrim("phone")
        FROM "players"
        GROUP BY btrim("phone")
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION
            'Cannot require players.phone: resolve duplicate phone numbers after trimming before applying this migration.';
    END IF;
END;
$$;

UPDATE "players"
SET "phone" = btrim("phone")
WHERE "phone" <> btrim("phone");

ALTER TABLE "players"
ALTER COLUMN "phone" SET NOT NULL;
