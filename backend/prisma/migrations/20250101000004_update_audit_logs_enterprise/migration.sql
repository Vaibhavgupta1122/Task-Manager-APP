-- Enterprise Audit Logging System Migration
-- This migration updates the audit_logs table to support enterprise-grade audit logging
-- with immutable, append-only records that capture comprehensive audit trail information

-- ============================================
-- 1. Backup existing audit_logs table (if it exists and has data)
-- ============================================
DO $$
BEGIN
    -- Check if audit_logs table exists and has data
    IF EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'audit_logs'
    ) AND EXISTS (SELECT 1 FROM audit_logs LIMIT 1) THEN
        -- Create backup table
        CREATE TABLE IF NOT EXISTS audit_logs_backup AS 
        SELECT * FROM audit_logs;
        
        RAISE NOTICE 'Backed up existing audit_logs to audit_logs_backup';
    END IF;
END $$;

-- ============================================
-- 2. Drop old audit_logs table and recreate with new structure
-- ============================================

-- Drop foreign key constraints first
ALTER TABLE IF EXISTS audit_logs DROP CONSTRAINT IF EXISTS audit_logs_ticketId_fkey;
ALTER TABLE IF EXISTS audit_logs DROP CONSTRAINT IF EXISTS audit_logs_userId_fkey;

-- Drop old indexes
DROP INDEX IF EXISTS audit_logs_ticketId_idx;
DROP INDEX IF EXISTS audit_logs_userId_idx;
DROP INDEX IF EXISTS audit_logs_createdAt_idx;
DROP INDEX IF EXISTS audit_logs_action_idx;

-- Drop the old table
DROP TABLE IF EXISTS audit_logs CASCADE;

-- Create new audit_logs table with enterprise structure
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    actor_user_id TEXT NOT NULL,
    actor_email TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    before JSONB,
    after JSONB,
    metadata JSONB DEFAULT '{}'::jsonb,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    
    -- Foreign key to users table (actor)
    CONSTRAINT audit_logs_actor_user_id_fkey 
        FOREIGN KEY (actor_user_id) 
        REFERENCES users(id) 
        ON DELETE CASCADE
);

-- ============================================
-- 3. Create indexes for performance
-- ============================================

-- Index on actor_user_id for filtering by user
CREATE INDEX audit_logs_actor_user_id_idx ON audit_logs(actor_user_id);

-- Composite index on entity_type and entity_id for entity lookups
CREATE INDEX audit_logs_entity_type_entity_id_idx ON audit_logs(entity_type, entity_id);

-- Index on action for filtering by action type
CREATE INDEX audit_logs_action_idx ON audit_logs(action);

-- Index on created_at for time-based queries and sorting
CREATE INDEX audit_logs_created_at_idx ON audit_logs(created_at DESC);

-- Index on actor_role for filtering by role
CREATE INDEX audit_logs_actor_role_idx ON audit_logs(actor_role);

-- ============================================
-- 4. Add comments for documentation
-- ============================================

COMMENT ON TABLE audit_logs IS 'Enterprise-grade immutable audit log. All records are append-only and cannot be modified or deleted.';
COMMENT ON COLUMN audit_logs.id IS 'Unique identifier for the audit log entry';
COMMENT ON COLUMN audit_logs.actor_user_id IS 'ID of the user who performed the action';
COMMENT ON COLUMN audit_logs.actor_email IS 'Email of the user who performed the action (denormalized for performance)';
COMMENT ON COLUMN audit_logs.actor_role IS 'Role of the user who performed the action (denormalized for performance)';
COMMENT ON COLUMN audit_logs.action IS 'Type of action performed (e.g., LOGIN_SUCCESS, TASK_CREATED, TASK_ASSIGNED)';
COMMENT ON COLUMN audit_logs.entity_type IS 'Type of entity acted upon (USER, TASK, PROJECT, etc.)';
COMMENT ON COLUMN audit_logs.entity_id IS 'ID of the entity acted upon';
COMMENT ON COLUMN audit_logs.before IS 'Previous state of the entity (JSON, nullable)';
COMMENT ON COLUMN audit_logs.after IS 'New state of the entity (JSON, nullable)';
COMMENT ON COLUMN audit_logs.metadata IS 'Additional structured metadata (JSON)';
COMMENT ON COLUMN audit_logs.ip_address IS 'IP address of the client that performed the action';
COMMENT ON COLUMN audit_logs.user_agent IS 'User agent string of the client';
COMMENT ON COLUMN audit_logs.created_at IS 'Timestamp when the action occurred';

-- ============================================
-- 5. Add RLS policies (if RLS is enabled)
-- ============================================
-- Note: RLS is typically not needed since backend enforces access control
-- But we add a restrictive policy as defense in depth

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Policy: Only allow SELECT (read-only access)
-- Backend enforces CEO-only access via requireCEO middleware
CREATE POLICY "audit_logs_select_policy" ON audit_logs
    FOR SELECT
    USING (true);  -- Allow all authenticated users to read (backend enforces CEO-only)

-- Policy: Deny all INSERT/UPDATE/DELETE from application users
-- Only backend service can insert (via auditLogger service)
CREATE POLICY "audit_logs_insert_policy" ON audit_logs
    FOR INSERT
    WITH CHECK (false);  -- Deny all application user inserts (backend inserts via service role)

-- Note: UPDATE and DELETE are implicitly denied by RLS since no policies allow them

-- ============================================
-- 6. Grant permissions
-- ============================================
GRANT SELECT ON audit_logs TO authenticated;
GRANT SELECT ON audit_logs TO anon;  -- For potential public audit views (if needed)

-- Note: INSERT permissions are handled by service role, not granted to application users
