-- Add approval fields to project_teams table (similar to project_managers)
DO $$
BEGIN
    -- Add approval_status column
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='project_teams' AND column_name='approval_status') THEN
        ALTER TABLE "project_teams" ADD COLUMN "approval_status" TEXT NOT NULL DEFAULT 'PENDING';
    END IF;
    
    -- Add approved_at column
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='project_teams' AND column_name='approved_at') THEN
        ALTER TABLE "project_teams" ADD COLUMN "approved_at" TIMESTAMP(3);
    END IF;
    
    -- Add approved_by column
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='project_teams' AND column_name='approved_by') THEN
        ALTER TABLE "project_teams" ADD COLUMN "approved_by" TEXT;
    END IF;
    
    -- Add ip_address column
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='project_teams' AND column_name='ip_address') THEN
        ALTER TABLE "project_teams" ADD COLUMN "ip_address" TEXT;
    END IF;
END $$;

-- Create index for approval_status
CREATE INDEX IF NOT EXISTS "project_teams_approval_status_idx" ON "project_teams"("approval_status");

-- Update existing records to APPROVED (backward compatibility)
UPDATE "project_teams" 
SET "approval_status" = 'APPROVED', "approved_at" = "created_at"
WHERE "approval_status" = 'PENDING' OR "approval_status" IS NULL;

