-- Fix Audit Logs RLS Policies
-- The previous migration had a policy that blocked ALL inserts
-- This migration allows the backend to insert audit logs

-- Drop the restrictive INSERT policy that was blocking all inserts
DROP POLICY IF EXISTS "audit_logs_insert_policy" ON audit_logs;

-- Drop the old SELECT policy
DROP POLICY IF EXISTS "audit_logs_select_policy" ON audit_logs;

-- For audit logs, we actually want to DISABLE RLS entirely
-- because the backend needs to insert logs regardless of the current user
-- and access control is enforced at the API level (CEO-only)
ALTER TABLE audit_logs DISABLE ROW LEVEL SECURITY;

-- Grant INSERT to authenticated role (backend uses this)
GRANT INSERT ON audit_logs TO authenticated;

-- Keep SELECT available for queries
GRANT SELECT ON audit_logs TO authenticated;

-- Comment explaining the approach
COMMENT ON TABLE audit_logs IS 'Audit logs with RLS disabled. Access control enforced at API level (CEO-only). Backend can insert regardless of current user context.';
