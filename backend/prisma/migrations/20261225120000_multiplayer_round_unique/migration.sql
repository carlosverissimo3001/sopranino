-- A round was created by whichever fetch got there first, so two at once made
-- two sessions for the same song. One of each keeps the room: a round that was
-- played out over one left open, then the earliest, which is the one the player
-- was shown. The rest stay in the player's history without a room, as they do
-- when a room is deleted, and the unique index below can be built. A player's
-- score in the room is left as it was announced.
UPDATE "game_sessions" AS gs
SET "multiplayer_room_id" = NULL
FROM (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "user_id", "multiplayer_room_id", "track_id"
      ORDER BY ("status" IN ('WON', 'LOST')) DESC, "created_at", "id"
    ) AS n
  FROM "game_sessions"
  WHERE "multiplayer_room_id" IS NOT NULL
) AS ranked
WHERE gs."id" = ranked."id" AND ranked.n > 1;

-- CreateIndex
CREATE UNIQUE INDEX "game_sessions_user_id_multiplayer_room_id_track_id_key" ON "game_sessions"("user_id", "multiplayer_room_id", "track_id");
