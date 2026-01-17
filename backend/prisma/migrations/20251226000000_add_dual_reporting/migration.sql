-- Add Dual Reporting Support
-- Primary reporting (managerId) is required, secondary reporting (secondaryManagerId) is optional

-- Add secondaryManagerId column to users table
DO $$
BEGIN
    -- Add secondaryManagerId column if it doesn't exist
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'users' 
        AND column_name = 'secondaryManagerId'
    ) THEN
        ALTER TABLE "users" 
        ADD COLUMN "secondaryManagerId" TEXT;
    END IF;
END $$;

-- Add foreign key constraint for secondaryManagerId
DO $$
BEGIN
    -- Check if foreign key already exists
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE constraint_name = 'users_secondaryManagerId_fkey'
        AND table_name = 'users'
    ) THEN
        ALTER TABLE "users" 
        ADD CONSTRAINT "users_secondaryManagerId_fkey" 
        FOREIGN KEY ("secondaryManagerId") 
        REFERENCES "users"("id") 
        ON DELETE SET NULL;
    END IF;
END $$;

-- Create index for secondaryManagerId
CREATE INDEX IF NOT EXISTS "users_secondaryManagerId_idx" ON "users"("secondaryManagerId");

-- Add comment for documentation
COMMENT ON COLUMN "users"."managerId" IS 'Primary reporting manager (required for dual reporting)';
COMMENT ON COLUMN "users"."secondaryManagerId" IS 'Secondary reporting manager (optional for dual reporting)';

