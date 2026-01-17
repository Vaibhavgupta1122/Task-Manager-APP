-- Production-Grade Audit Log Schema Enhancement
-- This migration adds canonical fields for deterministic, environment-consistent audit logging
-- 
-- CRITICAL: This migration is designed to be backward compatible
-- Existing audit logs will be preserved with default/computed values

-- Step 1: Add new columns with defaults to support existing data
-- Add timestamp column (canonical UTC timestamp)
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS timestamp TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Add action_type column (will be populated from existing 'action' column)
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS action_type VARCHAR(255);

-- Add summary column (short human-readable description)
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS summary TEXT;

-- Add environment column (local, development, production)
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS environment VARCHAR(50) NOT NULL DEFAULT 'production';

-- Add details column (structured JSON with before/after)
ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS details JSONB;

-- Step 2: Migrate existing data to new schema
-- Copy action to action_type
UPDATE audit_logs 
SET action_type = action 
WHERE action_type IS NULL;

-- Generate summary from existing data
UPDATE audit_logs 
SET summary = CASE 
    WHEN action = 'TASK_CREATED' THEN 'Task created: ' || COALESCE((after->>'title')::text, 'Untitled')
    WHEN action = 'TASK_UPDATED' THEN 'Task updated: ' || COALESCE((after->>'title')::text, 'Untitled')
    WHEN action = 'TASK_DELETED' THEN 'Task deleted: ' || COALESCE((before->>'title')::text, 'Untitled')
    WHEN action = 'TASK_STATUS_CHANGED' THEN 'Task status changed: ' || COALESCE((before->>'status')::text, '') || ' → ' || COALESCE((after->>'status')::text, '')
    WHEN action = 'TASK_ASSIGNED' THEN 'Task assigned'
    WHEN action = 'LOGIN_SUCCESS' THEN 'User logged in: ' || COALESCE(actor_email, 'Unknown')
    WHEN action = 'LOGIN_FAILURE' THEN 'Failed login attempt: ' || COALESCE(actor_email, 'Unknown')
    WHEN action = 'LOGOUT' THEN 'User logged out: ' || COALESCE(actor_email, 'Unknown')
    WHEN action = 'PASSWORD_CHANGED' THEN 'Password changed: ' || COALESCE(actor_email, 'Unknown')
    WHEN action = 'ACCESS_DENIED' THEN 'Access denied: ' || COALESCE(actor_email, 'Unknown')
    ELSE action || ' by ' || COALESCE(actor_email, 'Unknown')
END
WHERE summary IS NULL;

-- Migrate before/after to details structure
UPDATE audit_logs 
SET details = jsonb_build_object(
    'before', CASE WHEN before IS NOT NULL THEN before ELSE NULL END,
    'after', CASE WHEN after IS NOT NULL THEN after ELSE NULL END,
    'metadata', CASE WHEN metadata IS NOT NULL THEN metadata ELSE '{}'::jsonb END
)
WHERE details IS NULL;

-- Copy timestamp from created_at for existing records
UPDATE audit_logs 
SET timestamp = created_at 
WHERE timestamp = CURRENT_TIMESTAMP;

-- Step 3: Rename columns for new schema (maintaining backward compatibility)
-- Rename actor_user_id to actor_id
ALTER TABLE audit_logs RENAME COLUMN actor_user_id TO actor_id;

-- Step 4: Make action_type and summary NOT NULL now that data is populated
ALTER TABLE audit_logs ALTER COLUMN action_type SET NOT NULL;
ALTER TABLE audit_logs ALTER COLUMN summary SET NOT NULL;

-- Step 5: Update foreign key constraint to allow nullable actor (for system actions)
ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_user_id_fkey;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_actor_id_fkey 
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL;

-- Step 6: Create indexes for new columns
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_type ON audit_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_environment ON audit_logs(environment);

-- Step 7: Drop old indexes that are no longer needed
DROP INDEX IF EXISTS audit_logs_actor_user_id_idx;
DROP INDEX IF EXISTS audit_logs_action_idx;

-- Step 8: Add index for actor_id (renamed from actor_user_id)
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);

-- Step 9: Create a view for backward compatibility (optional, but helps with gradual migration)
CREATE OR REPLACE VIEW audit_logs_legacy AS
SELECT 
    id,
    actor_id as actor_user_id,
    actor_email,
    actor_role,
    action_type as action,
    entity_type,
    entity_id,
    (details->>'before')::jsonb as before,
    (details->>'after')::jsonb as after,
    metadata,
    ip_address,
    user_agent,
    created_at,
    timestamp,
    summary,
    environment
FROM audit_logs;

-- Step 10: Add comment to table documenting the schema
COMMENT ON TABLE audit_logs IS 'Production-grade audit log table. Append-only, immutable, and deterministic across all environments.';
COMMENT ON COLUMN audit_logs.timestamp IS 'Canonical UTC timestamp for consistent ordering across environments';
COMMENT ON COLUMN audit_logs.action_type IS 'Standardized action type (TASK_CREATED, TASK_UPDATED, TASK_DELETED, etc.)';
COMMENT ON COLUMN audit_logs.summary IS 'Short, human-readable summary of the action (e.g., "Task created: Fix login bug")';
COMMENT ON COLUMN audit_logs.details IS 'Structured JSON with before/after states and metadata';
COMMENT ON COLUMN audit_logs.environment IS 'Environment where action occurred (local, staging, production)';
COMMENT ON COLUMN audit_logs.actor_id IS 'User who performed the action (nullable for system actions)';
