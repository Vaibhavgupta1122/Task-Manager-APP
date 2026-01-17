-- ====================================================================
-- PRIORITY AUTOMATION SYSTEM - DATABASE MIGRATION
-- 
-- This migration adds fields for system-driven priority calculation
-- WITHOUT breaking existing functionality.
-- All changes are ADDITIVE ONLY - no destructive operations.
-- ====================================================================

-- Step 1: Create new ENUM types for priority automation (skip if already exist)
DO $$ BEGIN
    CREATE TYPE "SeveritySource" AS ENUM ('SYSTEM', 'RULE_ENGINE', 'MANUAL_OVERRIDE');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "Impact" AS ENUM ('SERVICE_DOWN', 'MULTIPLE_USERS', 'SINGLE_USER', 'INFORMATIONAL');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "Urgency" AS ENUM ('IMMEDIATE', 'HIGH', 'NORMAL', 'LOW');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Step 2: Add new columns to tickets table (all nullable initially for safety)
ALTER TABLE tickets 
  ADD COLUMN IF NOT EXISTS severity_source "SeveritySource" DEFAULT 'SYSTEM',
  ADD COLUMN IF NOT EXISTS severity_reason TEXT,
  ADD COLUMN IF NOT EXISTS severity_score INTEGER,
  ADD COLUMN IF NOT EXISTS impact "Impact" DEFAULT 'INFORMATIONAL',
  ADD COLUMN IF NOT EXISTS urgency "Urgency" DEFAULT 'NORMAL';

-- Step 3: Backfill existing tickets with default values
-- This ensures all existing tickets have valid impact/urgency values
UPDATE tickets 
SET 
  severity_source = 'SYSTEM',
  impact = 'INFORMATIONAL',
  urgency = 'NORMAL',
  severity_reason = 'Legacy ticket - defaults assigned during migration',
  severity_score = CASE 
    WHEN severity = 'P1' THEN 90
    WHEN severity = 'P2' THEN 60
    WHEN severity = 'P3' THEN 35
    WHEN severity = 'P4' THEN 15
    ELSE 15
  END
WHERE severity_source IS NULL;

-- Step 4: Create index on new fields for query performance
CREATE INDEX IF NOT EXISTS idx_tickets_impact ON tickets(impact);
CREATE INDEX IF NOT EXISTS idx_tickets_urgency ON tickets(urgency);
CREATE INDEX IF NOT EXISTS idx_tickets_severity_source ON tickets(severity_source);
CREATE INDEX IF NOT EXISTS idx_tickets_severity_score ON tickets(severity_score);

-- Step 5: Add comments for documentation
COMMENT ON COLUMN tickets.severity_source IS 'How the severity was determined: SYSTEM (auto), RULE_ENGINE (hard rule), or MANUAL_OVERRIDE (authorized user)';
COMMENT ON COLUMN tickets.severity_reason IS 'Human-readable explanation of why this severity was assigned';
COMMENT ON COLUMN tickets.severity_score IS 'Numeric score used to calculate severity (for transparency)';
COMMENT ON COLUMN tickets.impact IS 'Business impact level - drives priority calculation';
COMMENT ON COLUMN tickets.urgency IS 'Time sensitivity - drives priority calculation';

-- ====================================================================
-- VERIFICATION QUERIES (run these to verify migration success)
-- ====================================================================

-- Verify all tickets have required fields
-- SELECT COUNT(*) as total_tickets,
--        COUNT(severity_source) as has_source,
--        COUNT(impact) as has_impact,
--        COUNT(urgency) as has_urgency
-- FROM tickets;

-- Verify enum values are properly set
-- SELECT severity_source, COUNT(*) 
-- FROM tickets 
-- GROUP BY severity_source;

-- Verify impact/urgency distribution
-- SELECT impact, urgency, COUNT(*) 
-- FROM tickets 
-- GROUP BY impact, urgency 
-- ORDER BY COUNT(*) DESC;

