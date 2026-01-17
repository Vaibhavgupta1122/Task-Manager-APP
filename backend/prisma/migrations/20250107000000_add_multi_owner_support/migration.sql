-- Add Multi-Owner Support for Tickets
-- This migration adds optional multi-owner functionality while maintaining backward compatibility

-- Step 1: Create ticket_owners join table
CREATE TABLE IF NOT EXISTS "ticket_owners" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT (gen_random_uuid())::text,
    "ticket_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    CONSTRAINT "ticket_owners_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ticket_owners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Step 2: Create indexes for performance
CREATE UNIQUE INDEX IF NOT EXISTS "ticket_owners_ticket_id_user_id_key" ON "ticket_owners"("ticket_id", "user_id");
CREATE INDEX IF NOT EXISTS "ticket_owners_ticket_id_idx" ON "ticket_owners"("ticket_id");
CREATE INDEX IF NOT EXISTS "ticket_owners_user_id_idx" ON "ticket_owners"("user_id");

-- Step 3: Add index on created_on_behalf_of_id for improved query performance
CREATE INDEX IF NOT EXISTS "tickets_created_on_behalf_of_id_idx" ON "tickets"("created_on_behalf_of_id");

-- Step 4: Migrate existing tickets - Add owner records for backward compatibility
-- For each existing ticket, create an owner entry based on created_on_behalf_of_id or createdById
-- This ensures existing tickets continue to work with the new multi-owner system

-- Add owners for tickets with created_on_behalf_of_id (created on behalf of someone)
INSERT INTO "ticket_owners" ("ticket_id", "user_id", "is_primary", "created_at")
SELECT 
    t."id" as "ticket_id",
    t."created_on_behalf_of_id" as "user_id",
    true as "is_primary",
    t."createdAt" as "created_at"
FROM "tickets" t
WHERE t."created_on_behalf_of_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ticket_owners" to2 
    WHERE to2."ticket_id" = t."id" AND to2."user_id" = t."created_on_behalf_of_id"
  );

-- Add owners for tickets without created_on_behalf_of_id (created by self)
INSERT INTO "ticket_owners" ("ticket_id", "user_id", "is_primary", "created_at")
SELECT 
    t."id" as "ticket_id",
    t."createdById" as "user_id",
    true as "is_primary",
    t."createdAt" as "created_at"
FROM "tickets" t
WHERE t."created_on_behalf_of_id" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ticket_owners" to2 
    WHERE to2."ticket_id" = t."id" AND to2."user_id" = t."createdById"
  );

-- Migration complete
-- All existing tickets now have owner entries in ticket_owners table
-- New tickets can have multiple owners through this table

