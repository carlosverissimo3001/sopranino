-- AlterTable
-- New rooms only: the ones that exist keep what they were created with.
ALTER TABLE "multiplayer_rooms" ALTER COLUMN "findable" SET DEFAULT false;
