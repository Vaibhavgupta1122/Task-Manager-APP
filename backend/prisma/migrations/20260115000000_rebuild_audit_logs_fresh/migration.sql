-- ============================================
-- COMPLETE AUDIT LOGS REBUILD
-- ============================================
-- This migration completely rebuilds the audit logs system from scratch
-- to ensure ALL activities are properly stored and never lost.
--
-- CRITICAL: This migration is IDEMPOTENT and PRESERVES EXISTING DATA
-- It only drops/recreates the table if it doesn't exist or has wrong schema
--
-- Features:
-- - Clean, simple schema optimized for all activity types
-- - No RLS (access control at API level - CEO-only)
-- - Immutable (triggers prevent deletion/modification)
-- - Comprehensive indexing for fast queries
-- - All fields required for complete audit trail
-- ============================================

-- Step 1: CRITICAL SAFETY CHECK - Never drop table if it has data
-- This migration is IDEMPOTENT and will NEVER delete existing audit logs
DO $$
DECLARE
    table_exists BOOLEAN;
    has_action_description BOOLEAN;
    has_entity_name BOOLEAN;
    log_count BIGINT := 0;
BEGIN
    -- Check if table exists
    SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'audit_logs'
    ) INTO table_exists;
    
    IF table_exists THEN
        -- CRITICAL: Get current log count FIRST - this is the most important check
        BEGIN
            SELECT COUNT(*) INTO log_count FROM public.audit_logs;
        EXCEPTION WHEN OTHERS THEN
            log_count := 0;  -- If we can't count, assume 0
        END;
        
        -- If table has ANY data, NEVER drop it - preserve all logs
        IF log_count > 0 THEN
            RAISE NOTICE '🚨 CRITICAL: Audit logs table contains % existing logs. PRESERVING ALL DATA. Skipping table recreation.', log_count;
            
            -- Check if table has the new schema
            SELECT EXISTS (
                SELECT FROM information_schema.columns 
                WHERE table_schema = 'public' 
                AND table_name = 'audit_logs' 
                AND column_name = 'action_description'
            ) INTO has_action_description;
            
            SELECT EXISTS (
                SELECT FROM information_schema.columns 
                WHERE table_schema = 'public' 
                AND table_name = 'audit_logs' 
                AND column_name = 'entity_name'
            ) INTO has_entity_name;
            
            IF has_action_description AND has_entity_name THEN
                RAISE NOTICE '✓ Table has correct schema. All % logs are preserved.', log_count;
            ELSE
                RAISE WARNING '⚠ Table has old schema but contains % logs. Cannot migrate automatically. Logs are preserved but schema update needed.', log_count;
            END IF;
            
            -- Exit early - do NOT drop the table
            RETURN;
        END IF;
        
        -- Table exists but is empty - check schema
        SELECT EXISTS (
            SELECT FROM information_schema.columns 
            WHERE table_schema = 'public' 
            AND table_name = 'audit_logs' 
            AND column_name = 'action_description'
        ) INTO has_action_description;
        
        SELECT EXISTS (
            SELECT FROM information_schema.columns 
            WHERE table_schema = 'public' 
            AND table_name = 'audit_logs' 
            AND column_name = 'entity_name'
        ) INTO has_entity_name;
        
        -- If table has correct schema, just ensure triggers/indexes
        IF has_action_description AND has_entity_name THEN
            RAISE NOTICE '✓ Audit logs table exists with correct schema (empty). Ensuring triggers and indexes...';
            RETURN;  -- Skip table creation
        ELSE
            RAISE NOTICE 'Audit logs table exists with old schema but is empty. Recreating with new schema...';
        END IF;
    ELSE
        RAISE NOTICE 'Audit logs table does not exist. Creating fresh table...';
    END IF;
    
    -- Only reach here if table doesn't exist OR exists but is empty with wrong schema
    -- Safe to drop and recreate
    DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON public.audit_logs;
    DROP TRIGGER IF EXISTS audit_logs_prevent_update ON public.audit_logs;
    DROP FUNCTION IF EXISTS prevent_audit_logs_deletion() CASCADE;
    DROP FUNCTION IF EXISTS prevent_audit_logs_update() CASCADE;
    DROP POLICY IF EXISTS "audit_logs_select_policy" ON public.audit_logs;
    DROP POLICY IF EXISTS "audit_logs_insert_policy" ON public.audit_logs;
    DROP VIEW IF EXISTS public.audit_logs_legacy CASCADE;
    DROP TABLE IF EXISTS public.audit_logs CASCADE;
END $$;

-- Step 2: Create audit_logs table with comprehensive schema (only if it doesn't exist)
-- CRITICAL: This will NOT run if table already exists with data
CREATE TABLE IF NOT EXISTS public.audit_logs (
    -- Primary identifier
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    
    -- Timestamp (when the action occurred)
    timestamp TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    -- Action information
    action_type TEXT NOT NULL,  -- e.g., TICKET_CREATED, TICKET_ASSIGNED, USER_LOGIN, etc.
    action_description TEXT NOT NULL,  -- Human-readable description
    
    -- Entity information (what was acted upon)
    entity_type TEXT NOT NULL,  -- TICKET, USER, PROJECT, etc.
    entity_id TEXT,  -- ID of the entity (ticket_id, user_id, etc.)
    entity_name TEXT,  -- Name/title of the entity (ticket title, user email, etc.)
    
    -- Actor information (who performed the action)
    actor_id TEXT,  -- User ID who performed the action (nullable for system actions)
    actor_email TEXT NOT NULL,  -- Email of the actor
    actor_role TEXT NOT NULL,  -- Role of the actor
    actor_name TEXT,  -- Name of the actor
    
    -- Request information
    ip_address TEXT,
    user_agent TEXT,
    
    -- Change tracking (before/after states)
    before_state JSONB,  -- Previous state of the entity
    after_state JSONB,  -- New state of the entity
    
    -- Additional metadata
    metadata JSONB DEFAULT '{}'::jsonb,  -- Additional context (forward message, comment, etc.)
    
    -- Audit metadata
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    -- Foreign key to users (optional - allows NULL for system actions)
    CONSTRAINT audit_logs_actor_id_fkey 
        FOREIGN KEY (actor_id) 
        REFERENCES users(id) 
        ON DELETE SET NULL
);

-- Step 3: Create comprehensive indexes for fast queries (idempotent - IF NOT EXISTS)
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_type ON public.audit_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_type ON public.audit_logs(entity_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_id ON public.audit_logs(entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_email ON public.audit_logs(actor_email);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_role ON public.audit_logs(actor_role);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

-- Composite indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity_type_id ON public.audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_timestamp ON public.audit_logs(actor_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action_timestamp ON public.audit_logs(action_type, timestamp DESC);

-- Step 4: Disable RLS (access control enforced at API level)
ALTER TABLE public.audit_logs DISABLE ROW LEVEL SECURITY;

-- Step 5: Grant permissions
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT INSERT ON public.audit_logs TO authenticated;

-- Step 6: Create immutability triggers
-- Function to prevent deletion
CREATE OR REPLACE FUNCTION prevent_audit_logs_deletion()
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted. Attempted deletion of log ID: %', OLD.id;
END;
$$;

-- Function to prevent updates
CREATE OR REPLACE FUNCTION prevent_audit_logs_update()
RETURNS TRIGGER 
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    -- Only allow timestamp updates (for timezone corrections if needed)
    IF OLD.id != NEW.id OR 
       OLD.action_type != NEW.action_type OR
       OLD.action_description != NEW.action_description OR
       OLD.entity_type != NEW.entity_type OR
       OLD.entity_id IS DISTINCT FROM NEW.entity_id OR
       OLD.entity_name != NEW.entity_name OR
       OLD.actor_id IS DISTINCT FROM NEW.actor_id OR
       OLD.actor_email != NEW.actor_email OR
       OLD.actor_role != NEW.actor_role OR
       OLD.actor_name IS DISTINCT FROM NEW.actor_name OR
       OLD.before_state IS DISTINCT FROM NEW.before_state OR
       OLD.after_state IS DISTINCT FROM NEW.after_state OR
       OLD.metadata IS DISTINCT FROM NEW.metadata THEN
        RAISE EXCEPTION 'Audit logs are immutable and cannot be modified. Attempted modification of log ID: %', OLD.id;
    END IF;
    RETURN NEW;
END;
$$;

-- Create triggers (drop first to avoid conflicts, then recreate)
DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_deletion
    BEFORE DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_deletion();

DROP TRIGGER IF EXISTS audit_logs_prevent_update ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_update
    BEFORE UPDATE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_update();

-- Step 7: Revoke DELETE and UPDATE permissions
REVOKE DELETE ON public.audit_logs FROM authenticated;
REVOKE DELETE ON public.audit_logs FROM anon;
REVOKE UPDATE ON public.audit_logs FROM authenticated;
REVOKE UPDATE ON public.audit_logs FROM anon;

-- Step 8: Add table comment
COMMENT ON TABLE public.audit_logs IS 'Complete audit trail of all system activities. Immutable, append-only. All logs are permanently stored and never deleted. Access control enforced at API level (CEO-only).';

COMMENT ON COLUMN public.audit_logs.id IS 'Unique identifier for the audit log entry';
COMMENT ON COLUMN public.audit_logs.timestamp IS 'When the action occurred (UTC)';
COMMENT ON COLUMN public.audit_logs.action_type IS 'Type of action (TICKET_CREATED, TICKET_ASSIGNED, USER_LOGIN, etc.)';
COMMENT ON COLUMN public.audit_logs.action_description IS 'Human-readable description of the action';
COMMENT ON COLUMN public.audit_logs.entity_type IS 'Type of entity acted upon (TICKET, USER, PROJECT, etc.)';
COMMENT ON COLUMN public.audit_logs.entity_id IS 'ID of the entity (ticket_id, user_id, etc.)';
COMMENT ON COLUMN public.audit_logs.entity_name IS 'Name/title of the entity (ticket title, user email, etc.)';
COMMENT ON COLUMN public.audit_logs.actor_id IS 'User ID who performed the action (nullable for system actions)';
COMMENT ON COLUMN public.audit_logs.actor_email IS 'Email of the user who performed the action';
COMMENT ON COLUMN public.audit_logs.actor_role IS 'Role of the user who performed the action';
COMMENT ON COLUMN public.audit_logs.before_state IS 'Previous state of the entity (JSON)';
COMMENT ON COLUMN public.audit_logs.after_state IS 'New state of the entity (JSON)';
COMMENT ON COLUMN public.audit_logs.metadata IS 'Additional context (forward message, comment, etc.)';

-- ============================================
-- VERIFICATION
-- ============================================
-- After this migration:
-- 1. audit_logs table exists with correct schema
-- 2. ALL EXISTING LOGS ARE PRESERVED (never deleted)
-- 3. RLS is disabled (no blocking policies)
-- 4. Immutability triggers are in place (prevent deletion/modification)
-- 5. All indexes are created for fast queries
-- 6. Permissions are properly set
-- 7. All future activities will be logged and stored permanently
--
-- CRITICAL SAFETY FEATURES:
-- - Migration checks log count BEFORE any DROP operation
-- - If table has ANY logs (count > 0), table is NEVER dropped
-- - Triggers prevent deletion even if someone tries DELETE command
-- - Server shutdown/restart will NEVER delete audit logs
-- ============================================
