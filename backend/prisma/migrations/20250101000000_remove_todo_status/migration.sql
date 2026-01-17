-- Migration: Remove TODO status and standardize on OPEN
-- This migration:
-- 1. Updates all existing tickets with status='TODO' to status='OPEN'
-- 2. Removes 'TODO' from the Status enum
-- 3. Ensures all new tickets default to 'OPEN'

-- Step 1: Update all existing tickets with TODO status to OPEN
UPDATE tickets
SET status = 'OPEN'
WHERE status = 'TODO';

-- Step 2: Remove TODO from the Status enum
-- Note: PostgreSQL doesn't support removing enum values directly
-- We need to create a new enum without TODO and alter the column
DO $$
BEGIN
    -- Check if TODO exists in the enum
    IF EXISTS (
        SELECT 1 FROM pg_enum 
        WHERE enumlabel = 'TODO' 
        AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'Status')
    ) THEN
        -- Create a new enum type without TODO
        CREATE TYPE "Status_new" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'IN_REVIEW', 'COMPLETED', 'REOPENED');
        
        -- Alter the tickets table to use the new enum
        ALTER TABLE tickets 
        ALTER COLUMN status TYPE "Status_new" 
        USING status::text::"Status_new";
        
        -- Drop the old enum and rename the new one
        DROP TYPE "Status";
        ALTER TYPE "Status_new" RENAME TO "Status";
    END IF;
END $$;

-- Step 3: Ensure default is OPEN (should already be set, but ensure it)
ALTER TABLE tickets 
ALTER COLUMN status SET DEFAULT 'OPEN';

