-- An address belongs to whoever proves they can read it, not to whoever typed
-- it first. Any number of accounts may claim one; only one may have proved it.
DROP INDEX "users_email_key";

-- CreateIndex
CREATE INDEX "users_email_idx" ON "users"("email");

-- Prisma's schema language cannot express a partial index, so this one lives
-- only here.
CREATE UNIQUE INDEX "users_verified_email_key" ON "users"("email") WHERE "email_verified_at" IS NOT NULL;
