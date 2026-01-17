-- ============================================
-- Fix Audit Logs RLS Access Issue
-- ============================================
-- The latest security migration enabled RLS on audit_logs with a policy
-- that requires auth.uid() to be NOT NULL. However, the backend uses
-- asyncpg directly (not Supabase Auth context), so auth.uid() is NULL
-- and all SELECT queries are blocked, causing audit logs to not appear.
--
-- SOLUTION: Disable RLS on audit_logs table. Access control is already
-- enforced at the API level (CEO-only endpoint), so RLS is not needed.
-- This matches the original design intent from migration 20260112000000.
--
-- CRITICAL: This migration also ensures immutability triggers remain active
-- to prevent any accidental deletion of audit logs.
-- ============================================

-- Drop the RLS policies that are blocking access
DROP POLICY IF EXISTS "audit_logs_select_policy" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_insert_policy" ON public.audit_logs;

-- Disable RLS on audit_logs table
-- Access control is enforced at API level (CEO-only endpoint)
ALTER TABLE public.audit_logs DISABLE ROW LEVEL SECURITY;

-- Ensure proper permissions are granted
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT INSERT ON public.audit_logs TO authenticated;

-- CRITICAL: Re-ensure immutability triggers are in place
-- These were created in migration 20260112000002 but we need to verify they exist
-- and are working correctly after RLS changes

-- Function to prevent deletion (recreate if needed)
CREATE OR REPLACE FUNCTION prevent_audit_logs_deletion()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Audit logs are immutable and cannot be deleted. Attempted deletion of log ID: %', OLD.id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to prevent updates (recreate if needed)
CREATE OR REPLACE FUNCTION prevent_audit_logs_update()
RETURNS TRIGGER AS $$
BEGIN
    -- Allow only timestamp updates (for timezone corrections if needed)
    IF OLD.id != NEW.id OR 
       OLD.action_type != NEW.action_type OR
       OLD.entity_type != NEW.entity_type OR
       OLD.entity_id IS DISTINCT FROM NEW.entity_id OR
       OLD.summary != NEW.summary OR
       OLD.details IS DISTINCT FROM NEW.details OR
       OLD.actor_id IS DISTINCT FROM NEW.actor_id OR
       OLD.actor_email != NEW.actor_email OR
       OLD.actor_role != NEW.actor_role THEN
        RAISE EXCEPTION 'Audit logs are immutable and cannot be modified. Attempted modification of log ID: %', OLD.id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Ensure deletion prevention trigger exists
DROP TRIGGER IF EXISTS audit_logs_prevent_deletion ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_deletion
    BEFORE DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_deletion();

-- Ensure update prevention trigger exists
DROP TRIGGER IF EXISTS audit_logs_prevent_update ON public.audit_logs;
CREATE TRIGGER audit_logs_prevent_update
    BEFORE UPDATE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_logs_update();

-- Revoke DELETE and UPDATE permissions (additional safety)
REVOKE DELETE ON public.audit_logs FROM authenticated;
REVOKE DELETE ON public.audit_logs FROM anon;
REVOKE UPDATE ON public.audit_logs FROM authenticated;
REVOKE UPDATE ON public.audit_logs FROM anon;

-- Update table comment to reflect the approach
COMMENT ON TABLE public.audit_logs IS 'IMMUTABLE audit logs with RLS disabled. Access control enforced at API level (CEO-only). Backend can insert and query logs regardless of current user context. All audit logs are permanently stored and NEVER deleted. Triggers prevent deletion and modification.';

-- ============================================
-- VERIFICATION
-- ============================================
-- After this migration, the backend should be able to:
-- 1. INSERT audit logs (already working)
-- 2. SELECT audit logs for CEO users (was blocked, now fixed)
-- 3. All logs persist across server restarts and logouts
-- 4. All logs are protected from deletion by triggers
-- 5. All logs are protected from modification by triggers
-- ============================================
