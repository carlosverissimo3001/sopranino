-- AlterEnum
ALTER TYPE "TrackGroupType" ADD VALUE 'EVENT';

-- AlterTable
ALTER TABLE "track_groups" ADD COLUMN "starts_at" TIMESTAMP(3),
ADD COLUMN "ends_at" TIMESTAMP(3);
