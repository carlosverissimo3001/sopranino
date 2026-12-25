-- AlterTable
ALTER TABLE "game_sessions" ADD COLUMN "daily_date" DATE;

-- Backfill. Until now the song was drawn by UTC day, and created_at holds UTC
-- wall-clock time, so the date a daily was started on is the date whose song
-- it played. (No AT TIME ZONE: on a timestamp without a zone that would cast
-- through the session's own.) Where the old lookup let a player start the
-- same date more than once, only the earliest session keeps the date: the
-- rest stay in history, but no longer count as that date's daily, and the
-- unique index below can be built.
UPDATE "game_sessions" AS gs
SET "daily_date" = ranked.day
FROM (
  SELECT
    "id",
    "created_at"::date AS day,
    ROW_NUMBER() OVER (
      PARTITION BY "user_id", "created_at"::date
      ORDER BY "created_at", "id"
    ) AS n
  FROM "game_sessions"
  WHERE "mode" = 'DAILY'
) AS ranked
WHERE gs."id" = ranked."id" AND ranked.n = 1;

-- CreateIndex
CREATE UNIQUE INDEX "game_sessions_user_id_daily_date_key" ON "game_sessions"("user_id", "daily_date");
